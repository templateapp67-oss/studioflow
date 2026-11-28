-- Reliability ledger for Razorpay failed attempts, partial refunds and worker recovery.
begin;

alter table public.studioflow_payment_orders
  add column if not exists last_payment_failed_at timestamptz,
  add column if not exists last_payment_error_code text,
  add column if not exists last_payment_error text,
  add column if not exists refunded_amount_paise bigint not null default 0,
  add column if not exists refund_attempts integer not null default 0,
  add column if not exists refund_claimed_at timestamptz,
  add column if not exists refund_amount_paise bigint,
  add column if not exists refund_idempotency_key text;

alter table public.studioflow_payment_orders
  drop constraint if exists studioflow_payment_orders_refund_status_check;
alter table public.studioflow_payment_orders
  add constraint studioflow_payment_orders_refund_status_check
  check (refund_status is null or refund_status in ('required','pending','partial','processed','failed'));

alter table public.studioflow_payment_orders
  drop constraint if exists studioflow_payment_orders_refunded_amount_check;
alter table public.studioflow_payment_orders
  add constraint studioflow_payment_orders_refunded_amount_check
  check (refunded_amount_paise >= 0 and refunded_amount_paise <= amount_paise);

alter table public.studioflow_payment_orders
  drop constraint if exists studioflow_payment_orders_refund_attempts_check;
alter table public.studioflow_payment_orders
  add constraint studioflow_payment_orders_refund_attempts_check
  check (refund_attempts >= 0);

-- Preserve already-finalized legacy orders without fabricating refund references.
update public.studioflow_payment_orders
   set refunded_amount_paise = amount_paise
 where status = 'refunded' and refunded_amount_paise = 0;

create table if not exists public.studioflow_payment_attempts (
  payment_id text primary key,
  order_id text not null references public.studioflow_payment_orders(order_id) on delete cascade,
  amount_paise bigint not null check (amount_paise > 0),
  currency text not null check (currency = 'INR'),
  status text not null check (status in ('failed')),
  error_code text,
  error_description text,
  provider_created_at timestamptz,
  recorded_at timestamptz not null default now()
);
-- Existing ledgers may predate recorded_at. Leave their unknown times null;
-- set the default separately so only future inserts get a recording time.
alter table public.studioflow_payment_attempts
  add column if not exists recorded_at timestamptz,
  alter column recorded_at set default now();
create index if not exists studioflow_payment_attempts_order_idx
  on public.studioflow_payment_attempts(order_id, recorded_at desc nulls last);
alter table public.studioflow_payment_attempts enable row level security;
revoke all on public.studioflow_payment_attempts from public, anon, authenticated;
grant all on public.studioflow_payment_attempts to service_role;

create table if not exists public.studioflow_refund_events (
  provider_refund_id text primary key,
  order_id text not null references public.studioflow_payment_orders(order_id) on delete restrict,
  payment_id text not null,
  amount_paise bigint not null check (amount_paise > 0),
  status text not null check (status in ('pending','processed','failed')),
  error_description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists studioflow_refund_events_order_idx
  on public.studioflow_refund_events(order_id, status);
alter table public.studioflow_refund_events enable row level security;
revoke all on public.studioflow_refund_events from public, anon, authenticated;
grant all on public.studioflow_refund_events to service_role;

create or replace function public.studioflow_record_payment_failure(
  p_order text,
  p_payment text,
  p_amount bigint,
  p_currency text,
  p_error_code text,
  p_error_description text,
  p_created_at timestamptz default null
) returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  o public.studioflow_payment_orders;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trusted payment service role required' using errcode='42501';
  end if;
  if coalesce(p_order,'')='' or coalesce(p_payment,'')='' or p_amount<100 or p_currency<>'INR' then
    raise exception 'Invalid failed payment event' using errcode='22023';
  end if;

  select * into o
    from public.studioflow_payment_orders
   where order_id=p_order
   for update;
  if o.booking_id is null then
    return jsonb_build_object('recorded',false,'reason','unknown_order');
  end if;
  if o.amount_paise<>p_amount or o.currency<>p_currency then
    raise exception 'Failed payment does not match the registered INR order' using errcode='22023';
  end if;
  if o.status<>'created' or o.payment_id is not null then
    return jsonb_build_object('recorded',false,'reason','order_not_retryable');
  end if;

  insert into public.studioflow_payment_attempts(
    payment_id,order_id,amount_paise,currency,status,error_code,error_description,provider_created_at
  ) values (
    p_payment,p_order,p_amount,p_currency,'failed',
    left(nullif(p_error_code,''),100),
    left(nullif(p_error_description,''),300),
    p_created_at
  )
  on conflict(payment_id) do update set
    error_code=excluded.error_code,
    error_description=excluded.error_description,
    provider_created_at=coalesce(excluded.provider_created_at,public.studioflow_payment_attempts.provider_created_at)
  where public.studioflow_payment_attempts.order_id=excluded.order_id
    and public.studioflow_payment_attempts.amount_paise=excluded.amount_paise
    and public.studioflow_payment_attempts.currency=excluded.currency;

  if not exists (
    select 1 from public.studioflow_payment_attempts
     where payment_id=p_payment and order_id=p_order
       and amount_paise=p_amount and currency=p_currency
  ) then
    raise exception 'Failed payment reference conflicts with a different order' using errcode='23505';
  end if;

  update public.studioflow_payment_orders
     set last_payment_failed_at=coalesce(p_created_at,clock_timestamp()),
         last_payment_error_code=left(nullif(p_error_code,''),100),
         last_payment_error=left(nullif(p_error_description,''),300)
   where order_id=p_order;
  return jsonb_build_object('recorded',true,'status','failed','retryable',true);
end;
$function$;

create or replace function public.studioflow_prepare_refund_request(
  p_order text,
  p_payment text,
  p_target_amount bigint
) returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  o public.studioflow_payment_orders;
  remaining_amount bigint;
  pending_amount bigint;
  request_key text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trusted payment service role required' using errcode='42501';
  end if;
  select * into o from public.studioflow_payment_orders
   where order_id=p_order for update;
  if o.booking_id is null or o.payment_id is distinct from p_payment then
    raise exception 'Refund does not match the captured payment' using errcode='22023';
  end if;
  if p_target_amount is null or p_target_amount<100 or p_target_amount>o.amount_paise then
    raise exception 'Invalid refund target amount' using errcode='22023';
  end if;

  select coalesce(sum(amount_paise),0) into pending_amount
    from public.studioflow_refund_events
   where order_id=p_order and status='pending';

  -- Wait for the provider to settle the existing refund before issuing another.
  if pending_amount>0 then
    return jsonb_build_object(
      'complete',false,
      'pending',true,
      'amount_paise',0,
      'pending_amount_paise',pending_amount,
      'refunded_amount_paise',o.refunded_amount_paise,
      'idempotency_key',null
    );
  end if;
  remaining_amount:=greatest(0,p_target_amount-o.refunded_amount_paise);
  if remaining_amount=0 then
    return jsonb_build_object(
      'complete',true,
      'amount_paise',0,
      'refunded_amount_paise',o.refunded_amount_paise,
      'idempotency_key',null
    );
  end if;
  if o.status not in ('refund_required','refunding','refund_failed') then
    raise exception 'Payment order has not entered the approved refund state' using errcode='55000';
  end if;

  if o.refund_amount_paise is distinct from remaining_amount
     or nullif(o.refund_idempotency_key,'') is null then
    request_key:='sf_'||substr(md5(o.order_id||':'||remaining_amount::text||':'||(o.refund_attempts+1)::text),1,32);
    update public.studioflow_payment_orders
       set status='refunding',
           refund_status='required',
           refund_amount_paise=remaining_amount,
           refund_idempotency_key=request_key,
           refund_attempts=refund_attempts+1,
           refund_claimed_at=clock_timestamp(),
           refund_error=null
     where order_id=p_order;
  else
    request_key:=o.refund_idempotency_key;
    update public.studioflow_payment_orders
       set status='refunding',
           refund_claimed_at=clock_timestamp()
     where order_id=p_order;
  end if;

  return jsonb_build_object(
    'complete',false,
    'amount_paise',remaining_amount,
    'refunded_amount_paise',o.refunded_amount_paise,
    'idempotency_key',request_key
  );
end;
$function$;

create or replace function public.studioflow_record_refund_event(
  p_order text,
  p_payment text,
  p_refund text,
  p_amount bigint,
  p_status text,
  p_error text default null
) returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  o public.studioflow_payment_orders;
  processed_total bigint;
  pending_total bigint;
  required_refund boolean;
  event_status text;
  next_order_status text;
  next_refund_status text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trusted payment service role required' using errcode='42501';
  end if;
  if coalesce(p_order,'')='' or coalesce(p_payment,'')='' or coalesce(p_refund,'')=''
     or p_amount<1 or p_status not in ('pending','processed','failed') then
    raise exception 'Invalid provider refund event' using errcode='22023';
  end if;

  select * into o from public.studioflow_payment_orders
   where order_id=p_order for update;
  if o.booking_id is null or o.payment_id is distinct from p_payment then
    raise exception 'Refund event does not match the captured payment' using errcode='22023';
  end if;
  if p_amount>o.amount_paise then
    raise exception 'Provider refund exceeds the captured order amount' using errcode='22023';
  end if;
  required_refund:=o.status in ('refund_required','refunding','refund_failed');

  insert into public.studioflow_refund_events(
    provider_refund_id,order_id,payment_id,amount_paise,status,error_description
  ) values (
    p_refund,p_order,p_payment,p_amount,p_status,left(nullif(p_error,''),300)
  )
  on conflict(provider_refund_id) do update set
    status=case
      when public.studioflow_refund_events.status='processed' then 'processed'
      else excluded.status
    end,
    error_description=case when excluded.status='failed' then excluded.error_description else null end,
    updated_at=clock_timestamp()
  where public.studioflow_refund_events.order_id=excluded.order_id
    and public.studioflow_refund_events.payment_id=excluded.payment_id
    and public.studioflow_refund_events.amount_paise=excluded.amount_paise;

  if not exists (
    select 1 from public.studioflow_refund_events
     where provider_refund_id=p_refund and order_id=p_order
       and payment_id=p_payment and amount_paise=p_amount
  ) then
    raise exception 'Provider refund ID conflicts with a different refund' using errcode='23505';
  end if;

  select status into event_status
    from public.studioflow_refund_events
   where provider_refund_id=p_refund;

  select
    coalesce(sum(amount_paise) filter (where status='processed'),0),
    coalesce(sum(amount_paise) filter (where status='pending'),0)
  into processed_total,pending_total
  from public.studioflow_refund_events
  where order_id=p_order;

  if processed_total+pending_total>o.amount_paise then
    raise exception 'Cumulative provider refunds exceed the captured order amount' using errcode='22003';
  end if;

  next_refund_status:=case
    when processed_total>=o.amount_paise then 'processed'
    when pending_total>0 then 'pending'
    when processed_total>0 then 'partial'
    when event_status='failed' then 'failed'
    else 'required'
  end;
  next_order_status:=case
    when processed_total>=o.amount_paise then 'refunded'
    when event_status='failed' and required_refund and pending_total=0 then 'refund_failed'
    when required_refund and pending_total>0 then 'refunding'
    when required_refund then 'refund_required'
    else o.status
  end;

  update public.studioflow_payment_orders
     set refunded_amount_paise=processed_total,
         status=next_order_status,
         refund_status=next_refund_status,
         refund_id=p_refund,
         refund_error=case when event_status='failed' then left(coalesce(p_error,'Refund failed'),300) else null end,
         refunded_at=case when processed_total>=o.amount_paise then coalesce(refunded_at,clock_timestamp()) else null end,
         refund_claimed_at=case when pending_total>0 then clock_timestamp() else null end,
         refund_amount_paise=case when pending_total>0 then refund_amount_paise else null end,
         refund_idempotency_key=case when pending_total>0 then refund_idempotency_key else null end
   where order_id=p_order;

  update public.studioflow_bookings
     set payload=coalesce(payload,'{}'::jsonb)||jsonb_build_object(
       'paymentStatus',case when processed_total>=o.amount_paise then 'refunded'
                            when processed_total>0 then 'partially_refunded'
                            when pending_total>0 then 'refund_pending'
                            else coalesce(payload->>'paymentStatus','paid') end,
       'refundStatus',next_refund_status,
       'refundId',p_refund,
       'refundedAmountPaise',processed_total,
       'refundBalancePaise',greatest(0,o.amount_paise-processed_total)
     )
   where id=o.booking_id;

  return jsonb_build_object(
    'ok',true,
    'status',next_order_status,
    'refundStatus',next_refund_status,
    'refundedAmountPaise',processed_total,
    'remainingAmountPaise',greatest(0,o.amount_paise-processed_total)
  );
end;
$function$;

create or replace function public.studioflow_claim_refunds(p_limit integer default 10)
returns table(order_id text,payment_id text,amount_paise bigint)
language plpgsql
security definer
set search_path=''
as $function$
declare
  safe_limit integer:=greatest(1,least(coalesce(p_limit,10),50));
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trusted payment service role required' using errcode='42501';
  end if;

  return query
  with candidates as (
    select o.booking_id
      from public.studioflow_payment_orders o
     where o.payment_id is not null
       and o.currency='INR'
       and o.amount_paise>=100
       and o.refunded_amount_paise<o.amount_paise
       and (
         o.status in ('refund_required','refund_failed')
         or (o.status='refunding' and
             (o.refund_claimed_at is null or o.refund_claimed_at<=clock_timestamp()-interval '10 minutes'))
       )
     order by o.verified_at nulls first,o.created_at,o.order_id
     limit safe_limit
     for update skip locked
  ),
  claimed as (
    update public.studioflow_payment_orders o
       set status='refunding',refund_claimed_at=clock_timestamp()
      from candidates c
     where o.booking_id=c.booking_id
       and o.status in ('refund_required','refunding','refund_failed')
    returning o.order_id,o.payment_id,o.amount_paise
  )
  select c.order_id,c.payment_id,c.amount_paise from claimed c;
end;
$function$;

revoke all on function public.studioflow_record_payment_failure(text,text,bigint,text,text,text,timestamptz)
  from public,anon,authenticated;
revoke all on function public.studioflow_prepare_refund_request(text,text,bigint)
  from public,anon,authenticated;
revoke all on function public.studioflow_record_refund_event(text,text,text,bigint,text,text)
  from public,anon,authenticated;
revoke all on function public.studioflow_claim_refunds(integer)
  from public,anon,authenticated;
grant execute on function public.studioflow_record_payment_failure(text,text,bigint,text,text,text,timestamptz)
  to service_role;
grant execute on function public.studioflow_prepare_refund_request(text,text,bigint)
  to service_role;
grant execute on function public.studioflow_record_refund_event(text,text,text,bigint,text,text)
  to service_role;
grant execute on function public.studioflow_claim_refunds(integer)
  to service_role;

do $assert$
begin
  if to_regclass('public.studioflow_payment_orders') is null
     or to_regclass('public.studioflow_bookings') is null
     or to_regclass('public.studioflow_refund_events') is null
     or to_regclass('public.studioflow_payment_attempts') is null then
    raise exception 'Payment reliability migration prerequisites are missing';
  end if;
end;
$assert$;

commit;
