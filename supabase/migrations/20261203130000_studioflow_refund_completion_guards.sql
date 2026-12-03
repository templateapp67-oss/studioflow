-- Refund & cancellation audit (Category 2, pass 3): close the remaining
-- completion/balance/worker edge paths around the refund ledger.
--
-- 1. studioflow_private.collect_balance / complete_visit (20261128120000) settle
--    a confirmed booking's salon balance and close the visit, but had no refund
--    guard. The refund webhook (studioflow_record_refund_event, 20261203120100)
--    can net payload.amountPaid on a booking that is still live, so collecting
--    the balance or completing the visit afterwards would re-inflate paid_amount
--    to the full ticket and erase the refund netting. Both RPCs now refuse to
--    settle/complete while the booking's payment order is in the refund
--    lifecycle (refund_required / refunding / refund_failed / refunded). Every
--    existing authz, status, price and balance rule is preserved verbatim.
--
-- 2. public.studioflow_claim_refunds (20261128195000) re-claimed refund_failed
--    rows on every worker run with no attempt ceiling, so a permanently
--    rejected refund looped forever. It now skips orders with refund_attempts
--    >= 5. The new service-only studioflow_note_refund_worker_failure RPC lets
--    the worker record a failed attempt (incrementing the budget) when the
--    provider request throws, so transient-key retries are bounded too. An
--    explicit refundBooking requeue resets refund_attempts to 0.
--
-- 3. studioflow_private.complete_refund (20261116021507) is the legacy WhatsApp
--    refund completion path. It set status='refunded' without netting
--    payload.amountPaid or writing refundedAmountPaise, contradicting the
--    invariant established by 20261203120100. It has no active Edge caller, but
--    to remove the latent landmine it now delegates to the amount-aware
--    public.studioflow_record_refund_event so any future caller nets correctly.
--
-- Forward-only and idempotent (create or replace). Caller contracts, grants and
-- service-role gates are unchanged.

begin;

create or replace function studioflow_private.collect_balance(
  p_id uuid,
  p_method text default 'cash',
  p_amount numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  b public.studioflow_bookings;
  v_price numeric(10, 2);
  v_paid numeric(10, 2);
  v_due numeric(10, 2);
  v_collected numeric(10, 2);
  v_method text;
  v_branch text;
begin
  if v_actor is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  v_method := lower(btrim(coalesce(nullif(p_method, ''), 'cash')));
  if v_method not in ('cash', 'upi', 'card') then
    raise exception 'Choose cash, UPI or card';
  end if;

  select * into b from public.studioflow_bookings where id = p_id for update;
  if b.id is null then
    raise exception 'Booking unavailable' using errcode = '42501';
  end if;

  v_branch := coalesce(b.branch_id::text, nullif(b.payload->>'branchId', ''));
  if not studioflow_private.can_settle_salon_balance(b.owner_id, b.stylist_id, v_branch) then
    raise exception 'Booking unavailable' using errcode = '42501';
  end if;

  if b.status = 'cancelled' then
    raise exception 'This booking is cancelled';
  end if;
  if b.status = 'pending' then
    raise exception 'Confirm the online advance before collecting the salon balance';
  end if;

  -- Refund guard: a captured advance that has entered the refund lifecycle
  -- (queued, in flight, failed or fully refunded) must not be settled again.
  -- The refund webhook can net amountPaid on a still-live booking, so without
  -- this guard collect_balance would re-inflate paid_amount to the full ticket
  -- and erase the refund's financial netting.
  if exists (
    select 1 from public.studioflow_payment_orders o
    where o.booking_id = b.id
      and o.status in ('refund_required', 'refunding', 'refund_failed', 'refunded')
  ) then
    raise exception 'This booking has a refund in progress and cannot be settled';
  end if;

  v_price := case
    when coalesce(b.payload->>'servicePrice', '') ~ '^[0-9]+(\.[0-9]+)?$'
      then greatest(0::numeric, round((b.payload->>'servicePrice')::numeric, 2))
    else greatest(0::numeric, coalesce(b.total_amount, 0))
  end;
  v_paid := case
    when coalesce(b.payload->>'amountPaid', '') ~ '^[0-9]+(\.[0-9]+)?$'
      then greatest(0::numeric, round((b.payload->>'amountPaid')::numeric, 2))
    else greatest(0::numeric, coalesce(b.paid_amount, 0))
  end;
  v_due := greatest(0::numeric, round(v_price - v_paid, 2));

  if v_due <= 0 then
    update public.studioflow_bookings
       set paid_amount = v_price,
           remaining_amount = 0,
           payment_status = 'paid_full',
           payload = coalesce(b.payload, '{}'::jsonb) || jsonb_build_object(
             'amountPaid', v_price,
             'paidAmount', v_price,
             'totalAmount', v_price,
             'remainingAmount', 0,
             'paymentStatus', 'paid_full',
             'paymentRecordStatus', 'paid_full'
           )
     where id = b.id
     returning payload into b.payload;
    return b.payload;
  end if;

  v_collected := round(coalesce(p_amount, v_due), 2);
  if v_collected <> v_due then
    raise exception 'Collect the remaining salon balance';
  end if;

  update public.studioflow_bookings
     set paid_amount = v_price,
         remaining_amount = 0,
         payment_status = 'paid_full',
         payload = coalesce(b.payload, '{}'::jsonb) || jsonb_build_object(
           'amountPaid', v_price,
           'paidAmount', v_price,
           'totalAmount', v_price,
           'remainingAmount', 0,
           'paymentStatus', 'paid_full',
           'paymentRecordStatus', 'paid_full',
           'posMethod', v_method,
           'balanceMethod', v_method,
           'balanceCollectedAt', now()
         )
   where id = b.id
   returning payload into b.payload;
  return b.payload;
end $$;

create or replace function studioflow_private.complete_visit(
  p_id uuid,
  p_method text default 'cash',
  p_amount numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  b public.studioflow_bookings;
  v_payload jsonb;
  v_price numeric(10, 2);
  v_paid numeric(10, 2);
  v_due numeric(10, 2);
  v_branch text;
begin
  if v_actor is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  select * into b from public.studioflow_bookings where id = p_id for update;
  if b.id is null then
    raise exception 'Booking unavailable' using errcode = '42501';
  end if;
  v_branch := coalesce(b.branch_id::text, nullif(b.payload->>'branchId', ''));
  if not studioflow_private.can_settle_salon_balance(b.owner_id, b.stylist_id, v_branch) then
    raise exception 'Booking unavailable' using errcode = '42501';
  end if;
  if b.status in ('completed', 'cancelled') then
    raise exception 'This booking is already closed';
  end if;
  if b.status <> 'confirmed' then
    raise exception 'Only confirmed appointments can be completed';
  end if;
  if b.starts_at > now() then
    raise exception 'Visit has not started yet';
  end if;

  -- Refund guard: do not complete a visit whose online advance is being or has
  -- been refunded. Such a booking should be cancelled/rebooked, not closed as a
  -- paid visit (which would overwrite the netted refund state).
  if exists (
    select 1 from public.studioflow_payment_orders o
    where o.booking_id = b.id
      and o.status in ('refund_required', 'refunding', 'refund_failed', 'refunded')
  ) then
    raise exception 'This booking has a refund in progress and cannot be completed';
  end if;

  v_price := case
    when coalesce(b.payload->>'servicePrice', '') ~ '^[0-9]+(\.[0-9]+)?$'
      then greatest(0::numeric, round((b.payload->>'servicePrice')::numeric, 2))
    else greatest(0::numeric, coalesce(b.total_amount, 0))
  end;
  v_paid := case
    when coalesce(b.payload->>'amountPaid', '') ~ '^[0-9]+(\.[0-9]+)?$'
      then greatest(0::numeric, round((b.payload->>'amountPaid')::numeric, 2))
    else greatest(0::numeric, coalesce(b.paid_amount, 0))
  end;
  v_due := greatest(0::numeric, round(v_price - v_paid, 2));

  if v_due > 0 then
    v_payload := studioflow_private.collect_balance(p_id, coalesce(nullif(p_method, ''), 'cash'), coalesce(p_amount, v_due));
  else
    v_payload := b.payload;
  end if;

  v_payload := coalesce(v_payload, b.payload, '{}'::jsonb) || jsonb_build_object('status', 'completed');
  update public.studioflow_bookings
     set status = 'completed',
         payload = v_payload
   where id = p_id
   returning payload into v_payload;
  return v_payload;
end $$;

create or replace function public.studioflow_claim_refunds(p_limit integer default 10)
returns table(order_id text,payment_id text,amount_paise bigint)
language plpgsql
security definer
set search_path=''
as $function$
declare
  safe_limit integer:=greatest(1,least(coalesce(p_limit,10),50));
begin
  -- Retry cap: refund_attempts is bumped on each prepared provider request
  -- and on each worker failure (studioflow_note_refund_worker_failure). After
  -- 5 automatic attempts the order is left in refund_failed for manual
  -- intervention instead of looping forever; an explicit refundBooking
  -- requeue resets the budget. paymentHealth surfaces exhausted rows.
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
       and o.refund_attempts<5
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

-- Record a failed automatic refund attempt from the worker. Atomically moves a
-- claimed (refunding) order to retryable refund_failed and increments the retry
-- budget so a permanently failing provider request cannot loop forever. The
-- idempotency key is preserved so a later retry stays duplicate-safe; the
-- provider refund-list reconciliation in refundPayment prevents double refunds.
create or replace function public.studioflow_note_refund_worker_failure(
  p_order text,
  p_error text default null
) returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trusted payment service role required' using errcode='42501';
  end if;
  if coalesce(p_order,'')='' then
    raise exception 'Invalid refund order' using errcode='22023';
  end if;
  update public.studioflow_payment_orders
     set status='refund_failed',
         refund_status='failed',
         refund_error=left(coalesce(nullif(p_error,''),'Refund worker could not complete the provider request; retry scheduled.'),300),
         refund_attempts=refund_attempts+1
   where order_id=p_order
     and status='refunding';
  return jsonb_build_object('ok',true,'order_id',p_order);
end;
$function$;

revoke all on function public.studioflow_note_refund_worker_failure(text,text)
  from public,anon,authenticated;
grant execute on function public.studioflow_note_refund_worker_failure(text,text)
  to service_role;


-- Legacy refund completion now delegates to the amount-aware ledger RPC so it
-- can never leave a refunded booking with an un-netted paid amount. Requires a
-- captured payment (a refund without one is meaningless) and keeps the original
-- {ok,status,booking} return contract.
create or replace function studioflow_private.complete_refund(
  p_order text,
  p_refund text,
  p_ok boolean,
  p_error text
) returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare
  o public.studioflow_payment_orders;
  b public.studioflow_bookings;
  result jsonb;
begin
  select * into o from public.studioflow_payment_orders
   where order_id=p_order for update;
  if o.booking_id is null then
    raise exception 'Payment order for refund was not found';
  end if;
  if o.payment_id is null then
    raise exception 'Refund requires a captured payment';
  end if;
  result := public.studioflow_record_refund_event(
    p_order,
    o.payment_id,
    coalesce(nullif(p_refund,''),'legacy_'||substr(md5(p_order),1,16)),
    o.amount_paise,
    case when coalesce(p_ok,false) then 'processed' else 'failed' end,
    p_error
  );
  select payload into b.payload from public.studioflow_bookings where id=o.booking_id;
  return jsonb_build_object('ok',coalesce(p_ok,false),'status',result->>'status','booking',b.payload);
end;
$$;

revoke all on function studioflow_private.complete_refund(text,text,boolean,text) from public,anon,authenticated;
grant execute on function studioflow_private.complete_refund(text,text,boolean,text) to service_role;


-- CREATE OR REPLACE preserves the existing authenticated grants on
-- collect_balance / complete_visit (20261128120000); they are intentionally not
-- altered here. Re-assert the unchanged service-only gates on the refund RPCs.
revoke all on function public.studioflow_claim_refunds(integer) from public,anon,authenticated;
grant execute on function public.studioflow_claim_refunds(integer) to service_role;


do $assert$
begin
  if to_regclass('public.studioflow_payment_orders') is null
     or to_regclass('public.studioflow_bookings') is null
     or to_regclass('public.studioflow_refund_events') is null
     or to_regprocedure('public.studioflow_record_refund_event(text,text,text,bigint,text,text)') is null then
    raise exception 'Refund completion-guard migration prerequisites are missing';
  end if;
end;
$assert$;

commit;
