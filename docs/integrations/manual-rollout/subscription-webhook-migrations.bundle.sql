-- MANUAL REVIEW BUNDLE — six pending StudioFlow subscription and mandate lifecycle migrations.
-- Source order is timestamp order and each section is copied from the versioned
-- migration. Offline PGlite tests verify applying the chain twice is safe.
--
-- IMPORTANT: This script does not write supabase_migrations.schema_migrations.
-- Do not use it to bypass the protected Production workflow or owner-review
-- gates. If an authorized operator applies it outside the migration runner,
-- reconcile migration history only through the approved Supabase migration
-- repair procedure, after verifying each version's effects. Never insert
-- migration-history rows manually. Job 13 is retention and must remain intact.


-- ===== BEGIN supabase/migrations/20261211100000_subscription_webhook_durable_ingress.sql =====
-- Durable, raw-payload webhook receipts and an independently authenticated worker claim.
-- This extends the existing live and Test Mode ledgers; it does not create parallel queues.
begin;

alter table studioflow_commercial.subscription_webhook_events
  add column if not exists raw_payload text;
alter table studioflow_commercial.subscription_test_webhook_events
  add column if not exists raw_payload text;

create index if not exists subscription_webhook_events_queue_idx
  on studioflow_commercial.subscription_webhook_events(status, received_at)
  where raw_payload is not null;
create index if not exists subscription_test_webhook_events_queue_idx
  on studioflow_commercial.subscription_test_webhook_events(status, received_at)
  where raw_payload is not null;

create or replace function studioflow_commercial.enqueue_subscription_webhook(
  p_provider_event_id text,
  p_event_type text,
  p_payload_sha256 text,
  p_raw_payload text
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_row studioflow_commercial.subscription_webhook_events%rowtype;
  v_payload jsonb;
begin
  if p_provider_event_id is null or length(p_provider_event_id) not between 4 and 255
     or p_event_type is null or length(p_event_type) not between 1 and 100
     or p_payload_sha256 is null or p_payload_sha256 !~ '^[0-9a-f]{64}$'
     or p_raw_payload is null or octet_length(convert_to(p_raw_payload, 'UTF8')) not between 1 and 65536 then
    raise exception 'INVALID_WEBHOOK_RECEIPT';
  end if;
  begin
    v_payload := p_raw_payload::jsonb;
  exception when others then
    raise exception 'INVALID_WEBHOOK_RECEIPT';
  end;
  if jsonb_typeof(v_payload) is distinct from 'object' or v_payload->>'event' is distinct from p_event_type then
    raise exception 'INVALID_WEBHOOK_RECEIPT';
  end if;

  insert into studioflow_commercial.subscription_webhook_events(
    provider,provider_event_id,event_type,payload_sha256,raw_payload,status,attempts,claimed_at
  ) values ('razorpay',p_provider_event_id,p_event_type,p_payload_sha256,p_raw_payload,'received',0,null)
  on conflict(provider,provider_event_id) do nothing
  returning * into v_row;

  if found then
    return jsonb_build_object('accepted',true,'duplicate',false,'status','received');
  end if;

  select * into v_row
    from studioflow_commercial.subscription_webhook_events
   where provider='razorpay' and provider_event_id=p_provider_event_id
   for update;
  if v_row.payload_sha256 <> p_payload_sha256
     or v_row.event_type <> p_event_type
     or (v_row.raw_payload is not null and v_row.raw_payload <> p_raw_payload) then
    raise exception 'WEBHOOK_EVENT_PAYLOAD_CONFLICT';
  end if;
  if v_row.raw_payload is null and v_row.status <> 'processed' then
    update studioflow_commercial.subscription_webhook_events
       set raw_payload=p_raw_payload
     where id=v_row.id;
  end if;
  return jsonb_build_object('accepted',true,'duplicate',true,'status',v_row.status);
end;
$function$;

create or replace function studioflow_commercial.claim_subscription_webhook_events(
  p_limit integer default 1
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare v_events jsonb;
begin
  if p_limit is null or p_limit not between 1 and 10 then
    raise exception 'INVALID_WEBHOOK_CLAIM_LIMIT';
  end if;
  with candidates as (
    select id
      from studioflow_commercial.subscription_webhook_events
     where raw_payload is not null
       and (status in ('received','failed') or
            (status='processing' and claimed_at < clock_timestamp()-interval '5 minutes'))
     order by received_at,id
     for update skip locked
     limit p_limit
  ), claimed as (
    update studioflow_commercial.subscription_webhook_events e
       set status='processing',attempts=e.attempts+1,claimed_at=clock_timestamp(),last_error=null
      from candidates c
     where e.id=c.id
     returning e.provider_event_id,e.event_type,e.payload_sha256,e.raw_payload,e.received_at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'provider_event_id',provider_event_id,
    'event_type',event_type,
    'payload_sha256',payload_sha256,
    'raw_payload',raw_payload
  ) order by received_at), '[]'::jsonb)
    into v_events
    from claimed;
  return jsonb_build_object('events',v_events);
end;
$function$;

create or replace function studioflow_commercial.enqueue_subscription_test_webhook(
  p_provider_event_id text,
  p_event_type text,
  p_payload_sha256 text,
  p_raw_payload text
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_row studioflow_commercial.subscription_test_webhook_events%rowtype;
  v_payload jsonb;
begin
  if p_provider_event_id is null or length(p_provider_event_id) not between 4 and 255
     or p_event_type is null or length(p_event_type) not between 1 and 100
     or p_payload_sha256 is null or p_payload_sha256 !~ '^[0-9a-f]{64}$'
     or p_raw_payload is null or octet_length(convert_to(p_raw_payload, 'UTF8')) not between 1 and 65536 then
    raise exception 'INVALID_TEST_WEBHOOK_RECEIPT';
  end if;
  begin
    v_payload := p_raw_payload::jsonb;
  exception when others then
    raise exception 'INVALID_TEST_WEBHOOK_RECEIPT';
  end;
  if jsonb_typeof(v_payload) is distinct from 'object' or v_payload->>'event' is distinct from p_event_type then
    raise exception 'INVALID_TEST_WEBHOOK_RECEIPT';
  end if;

  insert into studioflow_commercial.subscription_test_webhook_events(
    provider,provider_event_id,event_type,payload_sha256,raw_payload,status,attempts,claimed_at
  ) values ('razorpay',p_provider_event_id,p_event_type,p_payload_sha256,p_raw_payload,'received',0,null)
  on conflict(provider,provider_event_id) do nothing
  returning * into v_row;

  if found then
    return jsonb_build_object('accepted',true,'duplicate',false,'status','received');
  end if;

  select * into v_row
    from studioflow_commercial.subscription_test_webhook_events
   where provider='razorpay' and provider_event_id=p_provider_event_id
   for update;
  if v_row.payload_sha256 <> p_payload_sha256
     or v_row.event_type <> p_event_type
     or (v_row.raw_payload is not null and v_row.raw_payload <> p_raw_payload) then
    raise exception 'TEST_WEBHOOK_EVENT_PAYLOAD_CONFLICT';
  end if;
  if v_row.raw_payload is null and v_row.status <> 'processed' then
    update studioflow_commercial.subscription_test_webhook_events
       set raw_payload=p_raw_payload
     where id=v_row.id;
  end if;
  return jsonb_build_object('accepted',true,'duplicate',true,'status',v_row.status);
end;
$function$;

create or replace function studioflow_commercial.claim_subscription_test_webhook_events(
  p_limit integer default 1
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare v_events jsonb;
begin
  if p_limit is null or p_limit not between 1 and 10 then
    raise exception 'INVALID_TEST_WEBHOOK_CLAIM_LIMIT';
  end if;
  with candidates as (
    select id
      from studioflow_commercial.subscription_test_webhook_events
     where raw_payload is not null
       and (status in ('received','failed') or
            (status='processing' and claimed_at < clock_timestamp()-interval '5 minutes'))
     order by received_at,id
     for update skip locked
     limit p_limit
  ), claimed as (
    update studioflow_commercial.subscription_test_webhook_events e
       set status='processing',attempts=e.attempts+1,claimed_at=clock_timestamp(),last_error=null
      from candidates c
     where e.id=c.id
     returning e.provider_event_id,e.event_type,e.payload_sha256,e.raw_payload,e.received_at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'provider_event_id',provider_event_id,
    'event_type',event_type,
    'payload_sha256',payload_sha256,
    'raw_payload',raw_payload
  ) order by received_at), '[]'::jsonb)
    into v_events
    from claimed;
  return jsonb_build_object('events',v_events);
end;
$function$;

-- Remove customer/payment payload text immediately after successful processing;
-- hashes and non-sensitive ledger metadata remain available for idempotency/audit.
create or replace function studioflow_commercial.finish_subscription_webhook_event(
  p_provider_event_id text,p_processed boolean,p_error text default null
) returns boolean language plpgsql security definer set search_path = ''
as $function$
begin
  update studioflow_commercial.subscription_webhook_events
     set status=case when p_processed then 'processed' else 'failed' end,
         processed_at=case when p_processed then clock_timestamp() else null end,
         last_error=case when p_processed then null else left(coalesce(p_error,'PROCESSING_FAILED'),200) end,
         raw_payload=case when p_processed then null else raw_payload end
   where provider='razorpay' and provider_event_id=p_provider_event_id;
  return found;
end;
$function$;

create or replace function studioflow_commercial.finish_subscription_test_webhook_event(
  p_provider_event_id text,p_processed boolean,p_error text default null
) returns boolean language plpgsql security definer set search_path = ''
as $function$
begin
  update studioflow_commercial.subscription_test_webhook_events
     set status=case when p_processed then 'processed' else 'failed' end,
         processed_at=case when p_processed then clock_timestamp() else null end,
         last_error=case when p_processed then null else left(coalesce(p_error,'PROCESSING_FAILED'),200) end,
         raw_payload=case when p_processed then null else raw_payload end
   where provider='razorpay' and provider_event_id=p_provider_event_id;
  return found;
end;
$function$;

create or replace function public.enqueue_subscription_webhook(
  p_provider_event_id text,p_event_type text,p_payload_sha256 text,p_raw_payload text
) returns jsonb language sql security invoker set search_path = ''
as $function$ select studioflow_commercial.enqueue_subscription_webhook($1,$2,$3,$4); $function$;
create or replace function public.claim_subscription_webhook_events(p_limit integer default 1)
returns jsonb language sql security invoker set search_path = ''
as $function$ select studioflow_commercial.claim_subscription_webhook_events($1); $function$;
create or replace function public.enqueue_subscription_test_webhook(
  p_provider_event_id text,p_event_type text,p_payload_sha256 text,p_raw_payload text
) returns jsonb language sql security invoker set search_path = ''
as $function$ select studioflow_commercial.enqueue_subscription_test_webhook($1,$2,$3,$4); $function$;
create or replace function public.claim_subscription_test_webhook_events(p_limit integer default 1)
returns jsonb language sql security invoker set search_path = ''
as $function$ select studioflow_commercial.claim_subscription_test_webhook_events($1); $function$;

revoke all on function studioflow_commercial.finish_subscription_webhook_event(text,boolean,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.enqueue_subscription_webhook(text,text,text,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.claim_subscription_webhook_events(integer) from public,anon,authenticated;
revoke all on function studioflow_commercial.enqueue_subscription_test_webhook(text,text,text,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.claim_subscription_test_webhook_events(integer) from public,anon,authenticated;
revoke all on function public.enqueue_subscription_webhook(text,text,text,text) from public,anon,authenticated;
revoke all on function public.claim_subscription_webhook_events(integer) from public,anon,authenticated;
revoke all on function public.enqueue_subscription_test_webhook(text,text,text,text) from public,anon,authenticated;
revoke all on function public.claim_subscription_test_webhook_events(integer) from public,anon,authenticated;

grant execute on function studioflow_commercial.finish_subscription_webhook_event(text,boolean,text) to service_role;
grant execute on function studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text) to service_role;
grant execute on function studioflow_commercial.enqueue_subscription_webhook(text,text,text,text) to service_role;
grant execute on function studioflow_commercial.claim_subscription_webhook_events(integer) to service_role;
grant execute on function studioflow_commercial.enqueue_subscription_test_webhook(text,text,text,text) to service_role;
grant execute on function studioflow_commercial.claim_subscription_test_webhook_events(integer) to service_role;
grant execute on function public.enqueue_subscription_webhook(text,text,text,text) to service_role;
grant execute on function public.claim_subscription_webhook_events(integer) to service_role;
grant execute on function public.enqueue_subscription_test_webhook(text,text,text,text) to service_role;
grant execute on function public.claim_subscription_test_webhook_events(integer) to service_role;

commit;

-- ===== END supabase/migrations/20261211100000_subscription_webhook_durable_ingress.sql =====

-- ===== BEGIN supabase/migrations/20261211103000_subscription_event_idempotency.sql =====
-- Phase 04: make payment/refund state monotonic across duplicated and
-- out-of-order webhook events, and provide a private credit-note dedupe lookup.

create or replace function studioflow_commercial.record_subscription_payment_attempt(
  p_order_id uuid,
  p_provider_payment_id text,
  p_status text,
  p_amount_paise bigint,
  p_currency text default 'INR',
  p_error_code text default null,
  p_error_description text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_order studioflow_commercial.subscription_orders%rowtype;
  v_result studioflow_commercial.subscription_payment_attempts%rowtype;
begin
  if p_provider_payment_id is null
     or p_provider_payment_id !~ '^pay_[A-Za-z0-9]+$'
     or p_status not in ('authorized','failed','captured')
     or p_amount_paise is null or p_amount_paise<=0 or p_currency<>'INR' then
    raise exception 'INVALID_PAYMENT_ATTEMPT';
  end if;

  select * into v_order
    from studioflow_commercial.subscription_orders
   where id=p_order_id for update;
  if not found or v_order.provider<>'razorpay'
     or v_order.amount_paise<>p_amount_paise then
    raise exception 'SUBSCRIPTION_ORDER_MISMATCH';
  end if;

  insert into studioflow_commercial.subscription_payment_attempts(
    owner_id,order_id,provider_payment_id,status,amount_paise,currency,
    error_code,error_description
  ) values (
    v_order.owner_id,p_order_id,p_provider_payment_id,p_status,p_amount_paise,
    p_currency,nullif(left(coalesce(p_error_code,''),100),''),
    nullif(left(coalesce(p_error_description,''),300),'')
  )
  on conflict(provider_payment_id) do update set
    status=case
      when studioflow_commercial.subscription_payment_attempts.status='captured'
        or excluded.status='captured' then 'captured'
      when studioflow_commercial.subscription_payment_attempts.status='failed'
        or excluded.status='failed' then 'failed'
      else 'authorized'
    end,
    error_code=case when excluded.status='captured' then null
      else coalesce(excluded.error_code,studioflow_commercial.subscription_payment_attempts.error_code) end,
    error_description=case when excluded.status='captured' then null
      else coalesce(excluded.error_description,studioflow_commercial.subscription_payment_attempts.error_description) end
  returning * into v_result;

  if v_result.order_id is distinct from p_order_id
     or v_result.owner_id is distinct from v_order.owner_id
     or v_result.amount_paise is distinct from p_amount_paise
     or v_result.currency is distinct from p_currency then
    raise exception 'PAYMENT_REFERENCE_CONFLICT';
  end if;
  return to_jsonb(v_result);
end;
$function$;

create or replace function studioflow_commercial.record_subscription_refund(
  p_provider_refund_id text,
  p_provider_payment_id text,
  p_amount_paise bigint,
  p_status text,
  p_reason text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_capture studioflow_commercial.subscription_payment_events%rowtype;
  v_existing studioflow_commercial.subscription_refunds%rowtype;
  v_total bigint;
  v_result studioflow_commercial.subscription_refunds%rowtype;
begin
  if p_provider_refund_id is null or p_provider_refund_id !~ '^rfnd_[A-Za-z0-9]+$'
     or p_provider_payment_id is null or p_provider_payment_id !~ '^pay_[A-Za-z0-9]+$'
     or p_amount_paise is null or p_amount_paise<=0
     or p_status not in ('created','processed','failed') then
    raise exception 'INVALID_SUBSCRIPTION_REFUND';
  end if;

  select * into v_capture
    from studioflow_commercial.subscription_payment_events
   where provider='razorpay' and provider_reference=p_provider_payment_id
     and entry_kind='capture' for update;
  if not found then raise exception 'CAPTURE_EVENT_NOT_FOUND'; end if;

  select * into v_existing
    from studioflow_commercial.subscription_refunds
   where provider_refund_id=p_provider_refund_id for update;
  if found then
    if v_existing.capture_event_id<>v_capture.id
       or v_existing.amount_paise<>p_amount_paise then
      raise exception 'REFUND_REFERENCE_CONFLICT';
    end if;
    -- Terminal provider states never regress, including processed -> created
    -- and failed -> created/processed deliveries arriving out of order.
    if v_existing.status in ('processed','failed') then
      return to_jsonb(v_existing);
    end if;
    if p_status='processed' then
      select coalesce(sum(amount_paise),0) into v_total
        from studioflow_commercial.subscription_refunds
       where capture_event_id=v_capture.id and status='processed';
      if v_total+p_amount_paise>v_capture.amount_paise then
        raise exception 'REFUND_EXCEEDS_CAPTURE';
      end if;
    end if;
    update studioflow_commercial.subscription_refunds
       set status=p_status,
           reason=coalesce(nullif(left(p_reason,250),''),reason),
           updated_at=now()
     where id=v_existing.id returning * into v_result;
    return to_jsonb(v_result);
  end if;

  select coalesce(sum(amount_paise),0) into v_total
    from studioflow_commercial.subscription_refunds
   where capture_event_id=v_capture.id and status='processed';
  if p_status='processed' and v_total+p_amount_paise>v_capture.amount_paise then
    raise exception 'REFUND_EXCEEDS_CAPTURE';
  end if;

  insert into studioflow_commercial.subscription_refunds(
    owner_id,workspace_term_id,capture_event_id,provider_refund_id,
    amount_paise,currency,status,reason
  ) values (
    v_capture.owner_id,v_capture.workspace_term_id,v_capture.id,
    p_provider_refund_id,p_amount_paise,v_capture.currency,p_status,
    nullif(left(p_reason,250),'')
  ) returning * into v_result;
  return to_jsonb(v_result);
end;
$function$;

create or replace function public.get_subscription_credit_note_for_refund(
  p_refund_id uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare v_note jsonb;
begin
  if p_refund_id is null then raise exception 'INVALID_REFUND_REFERENCE'; end if;
  select jsonb_build_object('id',id,'credit_note_number',credit_note_number,
      'pdf_storage_path',pdf_storage_path,'pdf_sha256',pdf_sha256)
    into v_note
    from studioflow_commercial.subscription_credit_notes
   where refund_id=p_refund_id;
  return v_note;
end;
$function$;

revoke all on function public.get_subscription_credit_note_for_refund(uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.get_subscription_credit_note_for_refund(uuid)
  to service_role;

-- ===== END supabase/migrations/20261211103000_subscription_event_idempotency.sql =====

-- ===== BEGIN supabase/migrations/20261211110000_razorpay_subscription_event_processing.sql =====
begin;

-- Phase 04 recurring Razorpay support. A mapping is provisioned only by the
-- trusted backend after a subscription has been created and verified with the
-- provider. Webhooks never create owner mappings from caller-controlled notes.

create table if not exists studioflow_commercial.razorpay_subscription_mappings (
  id uuid primary key default gen_random_uuid(),
  environment text not null check (environment in ('live','test')),
  provider_subscription_id text not null check (provider_subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  provider_plan_id text not null check (provider_plan_id ~ '^plan_[A-Za-z0-9]+$'),
  owner_id uuid not null references public.studioflow_accounts(user_id),
  plan_version_id uuid not null references studioflow_commercial.plan_versions(id),
  policy_version_id uuid not null references studioflow_commercial.policy_versions(id),
  status text not null default 'created'
    check (status in ('created','authenticated','active','pending','halted','paused','resumed','cancelled','completed')),
  provider_updated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (environment,provider_subscription_id),
  unique (id,owner_id,environment)
);
create index if not exists razorpay_subscription_mapping_owner_idx
  on studioflow_commercial.razorpay_subscription_mappings(owner_id,environment,status);
alter table studioflow_commercial.razorpay_subscription_mappings enable row level security;
revoke all on studioflow_commercial.razorpay_subscription_mappings from public,anon,authenticated,service_role;
grant all on studioflow_commercial.razorpay_subscription_mappings to service_role;
drop policy if exists razorpay_subscription_mappings_service_only on studioflow_commercial.razorpay_subscription_mappings;
create policy razorpay_subscription_mappings_service_only
  on studioflow_commercial.razorpay_subscription_mappings
  for all to service_role using (true) with check (true);

create table if not exists studioflow_commercial.razorpay_subscription_charges (
  id uuid primary key default gen_random_uuid(),
  mapping_id uuid not null references studioflow_commercial.razorpay_subscription_mappings(id),
  environment text not null default 'live' check (environment='live'),
  provider_invoice_id text not null check (provider_invoice_id ~ '^inv_[A-Za-z0-9]+$'),
  provider_payment_id text not null check (provider_payment_id ~ '^pay_[A-Za-z0-9]+$'),
  payment_event_id uuid not null unique references studioflow_commercial.subscription_payment_events(id),
  workspace_term_id uuid not null references studioflow_commercial.workspace_terms(id),
  provider_period_start timestamptz not null,
  provider_period_end timestamptz not null,
  amount_paise bigint not null check (amount_paise>0),
  currency text not null default 'INR' check (currency='INR'),
  created_at timestamptz not null default now(),
  check (provider_period_end>provider_period_start),
  unique (mapping_id,provider_invoice_id),
  unique (provider_payment_id),
  unique (mapping_id,provider_period_start,provider_period_end)
);
alter table studioflow_commercial.razorpay_subscription_charges enable row level security;
revoke all on studioflow_commercial.razorpay_subscription_charges from public,anon,authenticated,service_role;
grant all on studioflow_commercial.razorpay_subscription_charges to service_role;
drop policy if exists razorpay_subscription_charges_service_only on studioflow_commercial.razorpay_subscription_charges;
create policy razorpay_subscription_charges_service_only
  on studioflow_commercial.razorpay_subscription_charges
  for all to service_role using (true) with check (true);

create table if not exists studioflow_commercial.razorpay_subscription_payment_attempts (
  provider_payment_id text primary key check (provider_payment_id ~ '^pay_[A-Za-z0-9]+$'),
  mapping_id uuid not null references studioflow_commercial.razorpay_subscription_mappings(id),
  status text not null check (status in ('authorized','failed','captured')),
  amount_paise bigint not null check (amount_paise>0),
  currency text not null check (currency='INR'),
  error_code text,
  updated_at timestamptz not null default now()
);
alter table studioflow_commercial.razorpay_subscription_payment_attempts enable row level security;
revoke all on studioflow_commercial.razorpay_subscription_payment_attempts from public,anon,authenticated,service_role;
grant all on studioflow_commercial.razorpay_subscription_payment_attempts to service_role;
drop policy if exists razorpay_subscription_payment_attempts_service_only on studioflow_commercial.razorpay_subscription_payment_attempts;
create policy razorpay_subscription_payment_attempts_service_only
  on studioflow_commercial.razorpay_subscription_payment_attempts
  for all to service_role using (true) with check (true);

-- Test Mode keeps its own payment and refund evidence and can never write the
-- production payment, term, invoice, email, or refund ledgers.
create table if not exists studioflow_commercial.razorpay_subscription_test_charges (
  id uuid primary key default gen_random_uuid(),
  mapping_id uuid not null references studioflow_commercial.razorpay_subscription_mappings(id),
  environment text not null default 'test' check (environment='test'),
  provider_invoice_id text not null check (provider_invoice_id ~ '^inv_[A-Za-z0-9]+$'),
  provider_payment_id text not null check (provider_payment_id ~ '^pay_[A-Za-z0-9]+$'),
  period_start timestamptz not null,
  period_end timestamptz not null,
  amount_paise bigint not null check (amount_paise>0),
  currency text not null default 'INR' check (currency='INR'),
  created_at timestamptz not null default now(),
  check (period_end>period_start),
  unique(mapping_id,provider_invoice_id),
  unique(provider_payment_id),
  unique(mapping_id,period_start,period_end)
);
alter table studioflow_commercial.razorpay_subscription_test_charges enable row level security;
revoke all on studioflow_commercial.razorpay_subscription_test_charges from public,anon,authenticated,service_role;
grant all on studioflow_commercial.razorpay_subscription_test_charges to service_role;
drop policy if exists razorpay_subscription_test_charges_service_only on studioflow_commercial.razorpay_subscription_test_charges;
create policy razorpay_subscription_test_charges_service_only
  on studioflow_commercial.razorpay_subscription_test_charges
  for all to service_role using (true) with check (true);

create table if not exists studioflow_commercial.razorpay_subscription_test_payment_attempts (
  provider_payment_id text primary key check (provider_payment_id ~ '^pay_[A-Za-z0-9]+$'),
  mapping_id uuid not null references studioflow_commercial.razorpay_subscription_mappings(id),
  status text not null check (status in ('authorized','failed','captured')),
  amount_paise bigint not null check (amount_paise>0),
  currency text not null check (currency='INR'),
  error_code text,
  updated_at timestamptz not null default now()
);
alter table studioflow_commercial.razorpay_subscription_test_payment_attempts enable row level security;
revoke all on studioflow_commercial.razorpay_subscription_test_payment_attempts from public,anon,authenticated,service_role;
grant all on studioflow_commercial.razorpay_subscription_test_payment_attempts to service_role;
drop policy if exists razorpay_subscription_test_payment_attempts_service_only on studioflow_commercial.razorpay_subscription_test_payment_attempts;
create policy razorpay_subscription_test_payment_attempts_service_only
  on studioflow_commercial.razorpay_subscription_test_payment_attempts
  for all to service_role using (true) with check (true);

create table if not exists studioflow_commercial.razorpay_subscription_test_refunds (
  provider_refund_id text primary key check (provider_refund_id ~ '^rfnd_[A-Za-z0-9]+$'),
  provider_payment_id text not null check (provider_payment_id ~ '^pay_[A-Za-z0-9]+$'),
  mapping_id uuid not null references studioflow_commercial.razorpay_subscription_mappings(id),
  status text not null check (status in ('created','processed','failed')),
  amount_paise bigint not null check (amount_paise>0),
  currency text not null default 'INR' check (currency='INR'),
  updated_at timestamptz not null default now()
);
alter table studioflow_commercial.razorpay_subscription_test_refunds enable row level security;
revoke all on studioflow_commercial.razorpay_subscription_test_refunds from public,anon,authenticated,service_role;
grant all on studioflow_commercial.razorpay_subscription_test_refunds to service_role;
drop policy if exists razorpay_subscription_test_refunds_service_only on studioflow_commercial.razorpay_subscription_test_refunds;
create policy razorpay_subscription_test_refunds_service_only
  on studioflow_commercial.razorpay_subscription_test_refunds
  for all to service_role using (true) with check (true);

create or replace function public.register_razorpay_subscription_mapping(
  p_environment text,
  p_provider_subscription_id text,
  p_provider_plan_id text,
  p_owner_id uuid,
  p_plan_version_id uuid,
  p_policy_version_id uuid,
  p_provider_plan_amount_paise bigint,
  p_provider_plan_currency text default 'INR'
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare v_plan studioflow_commercial.plan_versions%rowtype;
        v_mapping studioflow_commercial.razorpay_subscription_mappings%rowtype;
begin
  if p_environment not in ('live','test')
     or p_provider_subscription_id is null or p_provider_subscription_id !~ '^sub_[A-Za-z0-9]+$'
     or p_provider_plan_id is null or p_provider_plan_id !~ '^plan_[A-Za-z0-9]+$'
     or p_owner_id is null or p_plan_version_id is null or p_policy_version_id is null
     or p_provider_plan_currency is distinct from 'INR'
     or p_provider_plan_amount_paise is null or p_provider_plan_amount_paise<=0 then
    raise exception 'INVALID_RAZORPAY_SUBSCRIPTION_MAPPING';
  end if;
  select * into v_plan from studioflow_commercial.plan_versions
   where id=p_plan_version_id and billing_period in ('days_30','annual');
  if not found or v_plan.currency<>'INR'
     or v_plan.price_paise is distinct from p_provider_plan_amount_paise then
    raise exception 'RAZORPAY_SUBSCRIPTION_PLAN_MISMATCH';
  end if;
  if not exists(select 1 from public.studioflow_accounts where user_id=p_owner_id)
     or not exists(select 1 from studioflow_commercial.policy_versions where id=p_policy_version_id) then
    raise exception 'RAZORPAY_SUBSCRIPTION_OWNER_OR_POLICY_NOT_FOUND';
  end if;
  insert into studioflow_commercial.razorpay_subscription_mappings(
    environment,provider_subscription_id,provider_plan_id,owner_id,
    plan_version_id,policy_version_id,status
  ) values (
    p_environment,p_provider_subscription_id,p_provider_plan_id,p_owner_id,
    p_plan_version_id,p_policy_version_id,'created'
  ) on conflict(environment,provider_subscription_id) do nothing
  returning * into v_mapping;
  if not found then
    select * into v_mapping from studioflow_commercial.razorpay_subscription_mappings
     where environment=p_environment and provider_subscription_id=p_provider_subscription_id
     for update;
    if v_mapping.owner_id<>p_owner_id or v_mapping.provider_plan_id<>p_provider_plan_id
       or v_mapping.plan_version_id<>p_plan_version_id
       or v_mapping.policy_version_id<>p_policy_version_id then
      raise exception 'RAZORPAY_SUBSCRIPTION_MAPPING_CONFLICT';
    end if;
  end if;
  return to_jsonb(v_mapping);
end;
$function$;

create or replace function public.get_razorpay_subscription_mapping(
  p_environment text,p_provider_subscription_id text
) returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
declare v_mapping jsonb;
begin
  if p_environment not in ('live','test') or p_provider_subscription_id is null
     or p_provider_subscription_id !~ '^sub_[A-Za-z0-9]+$' then
    raise exception 'INVALID_RAZORPAY_SUBSCRIPTION_REFERENCE';
  end if;
  select to_jsonb(m) into v_mapping
    from studioflow_commercial.razorpay_subscription_mappings m
   where m.environment=p_environment
     and m.provider_subscription_id=p_provider_subscription_id;
  return v_mapping;
end;
$function$;

create or replace function public.sync_razorpay_subscription_mapping(
  p_environment text,p_provider_subscription_id text,p_provider_plan_id text,
  p_status text,p_provider_updated_at timestamptz
) returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare v_mapping studioflow_commercial.razorpay_subscription_mappings%rowtype;
begin
  if p_environment not in ('live','test') or p_provider_subscription_id is null
     or p_provider_subscription_id !~ '^sub_[A-Za-z0-9]+$'
     or p_provider_plan_id is null or p_provider_plan_id !~ '^plan_[A-Za-z0-9]+$'
     or p_status not in ('created','authenticated','active','pending','halted','paused','resumed','cancelled','completed')
     or p_provider_updated_at is null then
    raise exception 'INVALID_RAZORPAY_SUBSCRIPTION_STATE';
  end if;
  select * into v_mapping from studioflow_commercial.razorpay_subscription_mappings
   where environment=p_environment and provider_subscription_id=p_provider_subscription_id
   for update;
  if not found then raise exception 'SUBSCRIPTION_MAPPING_NOT_FOUND'; end if;
  if v_mapping.provider_plan_id<>p_provider_plan_id then
    raise exception 'RAZORPAY_SUBSCRIPTION_PLAN_MAPPING_CONFLICT';
  end if;
  if v_mapping.provider_updated_at is null or p_provider_updated_at>v_mapping.provider_updated_at then
    update studioflow_commercial.razorpay_subscription_mappings
       set status=p_status,provider_updated_at=p_provider_updated_at,updated_at=now()
     where id=v_mapping.id returning * into v_mapping;
  end if;
  return to_jsonb(v_mapping);
end;
$function$;

create or replace function studioflow_commercial.activate_razorpay_subscription_charge(
  p_environment text,p_provider_subscription_id text,p_provider_plan_id text,
  p_provider_invoice_id text,p_provider_payment_id text,
  p_period_start timestamptz,p_period_end timestamptz,
  p_amount_paise bigint,p_currency text default 'INR'
) returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_mapping studioflow_commercial.razorpay_subscription_mappings%rowtype;
  v_plan studioflow_commercial.plan_versions%rowtype;
  v_existing studioflow_commercial.razorpay_subscription_charges%rowtype;
  v_capture studioflow_commercial.subscription_payment_events%rowtype;
  v_term studioflow_commercial.workspace_terms%rowtype;
  v_owner_term studioflow_commercial.workspace_terms%rowtype;
  v_start timestamptz;
  v_end timestamptz;
  v_period_seconds numeric;
begin
  if p_environment is distinct from 'live'
     or p_provider_subscription_id is null or p_provider_subscription_id !~ '^sub_[A-Za-z0-9]+$'
     or p_provider_plan_id is null or p_provider_plan_id !~ '^plan_[A-Za-z0-9]+$'
     or p_provider_invoice_id is null or p_provider_invoice_id !~ '^inv_[A-Za-z0-9]+$'
     or p_provider_payment_id is null or p_provider_payment_id !~ '^pay_[A-Za-z0-9]+$'
     or p_period_start is null or p_period_end is null or p_period_end<=p_period_start
     or p_amount_paise is null or p_amount_paise<=0 or p_currency is distinct from 'INR' then
    raise exception 'INVALID_RAZORPAY_SUBSCRIPTION_CHARGE';
  end if;
  select * into v_mapping from studioflow_commercial.razorpay_subscription_mappings
   where environment='live' and provider_subscription_id=p_provider_subscription_id
   for update;
  if not found then raise exception 'SUBSCRIPTION_MAPPING_NOT_FOUND'; end if;
  if v_mapping.provider_plan_id<>p_provider_plan_id then
    raise exception 'RAZORPAY_SUBSCRIPTION_PLAN_MAPPING_CONFLICT';
  end if;
  select * into v_plan from studioflow_commercial.plan_versions
   where id=v_mapping.plan_version_id;
  if not found or v_plan.billing_period not in ('days_30','annual')
     or v_plan.price_paise is distinct from p_amount_paise
     or v_plan.currency is distinct from p_currency then
    raise exception 'RAZORPAY_SUBSCRIPTION_CHARGE_PLAN_MISMATCH';
  end if;
  v_period_seconds:=extract(epoch from (p_period_end-p_period_start));
  if (v_plan.billing_period='days_30' and v_period_seconds not between 27*86400 and 33*86400)
     or (v_plan.billing_period='annual' and v_period_seconds not between 360*86400 and 370*86400) then
    raise exception 'RAZORPAY_SUBSCRIPTION_PERIOD_MISMATCH';
  end if;

  select * into v_existing from studioflow_commercial.razorpay_subscription_charges
   where mapping_id=v_mapping.id and (provider_invoice_id=p_provider_invoice_id
      or provider_payment_id=p_provider_payment_id) for update;
  if found then
    if v_existing.provider_invoice_id<>p_provider_invoice_id
       or v_existing.provider_payment_id<>p_provider_payment_id
       or v_existing.amount_paise<>p_amount_paise
       or v_existing.provider_period_start<>p_period_start
       or v_existing.provider_period_end<>p_period_end then
      raise exception 'RAZORPAY_SUBSCRIPTION_CHARGE_CONFLICT';
    end if;
    return jsonb_build_object('success',true,'duplicate',true,
      'term_id',v_existing.workspace_term_id,'charge_id',v_existing.id);
  end if;
  if exists(select 1 from studioflow_commercial.razorpay_subscription_charges
      where provider_invoice_id=p_provider_invoice_id or provider_payment_id=p_provider_payment_id) then
    raise exception 'RAZORPAY_SUBSCRIPTION_PAYMENT_REFERENCE_CONFLICT';
  end if;
  if exists(select 1 from studioflow_commercial.razorpay_subscription_charges
      where mapping_id=v_mapping.id and provider_period_start=p_period_start
        and provider_period_end=p_period_end) then
    raise exception 'RAZORPAY_SUBSCRIPTION_PERIOD_ALREADY_PROCESSED';
  end if;
  select * into v_capture from studioflow_commercial.subscription_payment_events
   where provider='razorpay' and entry_kind='capture'
     and provider_reference=p_provider_payment_id for update;
  if found then raise exception 'PAYMENT_REFERENCE_ALREADY_RECORDED'; end if;

  perform 1 from public.studioflow_accounts where user_id=v_mapping.owner_id for update;
  if not found then raise exception 'WORKSPACE_NOT_FOUND'; end if;
  select * into v_owner_term from studioflow_commercial.workspace_terms
   where owner_id=v_mapping.owner_id order by starts_at desc limit 1 for update;
  v_start:=greatest(p_period_start,coalesce(v_owner_term.ends_at,p_period_start));
  v_end:=v_start+(p_period_end-p_period_start);
  insert into studioflow_commercial.workspace_terms(
    owner_id,plan_version_id,policy_version_id,starts_at,ends_at,request_key
  ) values (
    v_mapping.owner_id,v_mapping.plan_version_id,v_mapping.policy_version_id,
    v_start,v_end,'razorpay-subscription:'||p_environment||':'||p_provider_invoice_id
  ) returning * into v_term;
  insert into studioflow_commercial.subscription_payment_events(
    owner_id,workspace_term_id,provider,provider_reference,entry_kind,
    amount_paise,currency,verified_at
  ) values (
    v_mapping.owner_id,v_term.id,'razorpay',p_provider_payment_id,'capture',
    p_amount_paise,p_currency,clock_timestamp()
  ) returning * into v_capture;
  insert into studioflow_commercial.razorpay_subscription_charges(
    mapping_id,environment,provider_invoice_id,provider_payment_id,
    payment_event_id,workspace_term_id,provider_period_start,provider_period_end,
    amount_paise,currency
  ) values (
    v_mapping.id,'live',p_provider_invoice_id,p_provider_payment_id,
    v_capture.id,v_term.id,p_period_start,p_period_end,p_amount_paise,p_currency
  ) returning * into v_existing;
  update studioflow_commercial.razorpay_subscription_mappings
     set status='active',updated_at=now()
   where id=v_mapping.id;
  return jsonb_build_object('success',true,'duplicate',false,
    'term_id',v_term.id,'charge_id',v_existing.id,'payment_event_id',v_capture.id);
end;
$function$;

create or replace function public.record_razorpay_subscription_attempt(
  p_environment text,p_provider_subscription_id text,p_provider_plan_id text,
  p_provider_payment_id text,p_status text,p_amount_paise bigint,
  p_currency text default 'INR',p_error_code text default null
) returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare v_mapping studioflow_commercial.razorpay_subscription_mappings%rowtype;
        v_attempt jsonb;
begin
  if p_environment not in ('live','test') or p_provider_subscription_id is null
     or p_provider_subscription_id !~ '^sub_[A-Za-z0-9]+$'
     or p_provider_plan_id is null or p_provider_plan_id !~ '^plan_[A-Za-z0-9]+$'
     or p_provider_payment_id is null or p_provider_payment_id !~ '^pay_[A-Za-z0-9]+$'
     or p_status not in ('authorized','failed','captured') or p_amount_paise is null or p_amount_paise<=0
     or p_currency is distinct from 'INR' then
    raise exception 'INVALID_RAZORPAY_SUBSCRIPTION_ATTEMPT';
  end if;
  select * into v_mapping from studioflow_commercial.razorpay_subscription_mappings
   where environment=p_environment and provider_subscription_id=p_provider_subscription_id
   for update;
  if not found then raise exception 'SUBSCRIPTION_MAPPING_NOT_FOUND'; end if;
  if v_mapping.provider_plan_id<>p_provider_plan_id then raise exception 'RAZORPAY_SUBSCRIPTION_PLAN_MAPPING_CONFLICT'; end if;
  if exists(select 1 from studioflow_commercial.razorpay_subscription_charges where provider_payment_id=p_provider_payment_id)
     or exists(select 1 from studioflow_commercial.razorpay_subscription_test_charges where provider_payment_id=p_provider_payment_id) then
    raise exception 'PAYMENT_ALREADY_CAPTURED';
  end if;
  if p_environment='live' then
    insert into studioflow_commercial.razorpay_subscription_payment_attempts(
      provider_payment_id,mapping_id,status,amount_paise,currency,error_code
    ) values (p_provider_payment_id,v_mapping.id,p_status,p_amount_paise,p_currency,nullif(left(p_error_code,80),''))
    on conflict(provider_payment_id) do update set
      status=case when studioflow_commercial.razorpay_subscription_payment_attempts.status='failed'
        then 'failed' else excluded.status end,
      error_code=coalesce(excluded.error_code,studioflow_commercial.razorpay_subscription_payment_attempts.error_code),
      updated_at=now()
    where studioflow_commercial.razorpay_subscription_payment_attempts.mapping_id=excluded.mapping_id
      and studioflow_commercial.razorpay_subscription_payment_attempts.amount_paise=excluded.amount_paise
      and studioflow_commercial.razorpay_subscription_payment_attempts.currency=excluded.currency
    returning jsonb_build_object('payment_id',provider_payment_id,'status',status,'environment','live') into v_attempt;
  else
    insert into studioflow_commercial.razorpay_subscription_test_payment_attempts(
      provider_payment_id,mapping_id,status,amount_paise,currency,error_code
    ) values (p_provider_payment_id,v_mapping.id,p_status,p_amount_paise,p_currency,nullif(left(p_error_code,80),''))
    on conflict(provider_payment_id) do update set
      status=case when studioflow_commercial.razorpay_subscription_test_payment_attempts.status='failed'
        then 'failed' else excluded.status end,
      error_code=coalesce(excluded.error_code,studioflow_commercial.razorpay_subscription_test_payment_attempts.error_code),
      updated_at=now()
    where studioflow_commercial.razorpay_subscription_test_payment_attempts.mapping_id=excluded.mapping_id
      and studioflow_commercial.razorpay_subscription_test_payment_attempts.amount_paise=excluded.amount_paise
      and studioflow_commercial.razorpay_subscription_test_payment_attempts.currency=excluded.currency
    returning jsonb_build_object('payment_id',provider_payment_id,'status',status,'environment','test') into v_attempt;
  end if;
  if v_attempt is null then raise exception 'RAZORPAY_SUBSCRIPTION_ATTEMPT_CONFLICT'; end if;
  return v_attempt;
end;
$function$;

create or replace function public.record_test_razorpay_subscription_charge(
  p_provider_subscription_id text,p_provider_plan_id text,p_provider_invoice_id text,
  p_provider_payment_id text,p_period_start timestamptz,p_period_end timestamptz,
  p_amount_paise bigint,p_currency text default 'INR'
) returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare v_mapping studioflow_commercial.razorpay_subscription_mappings%rowtype;
        v_existing studioflow_commercial.razorpay_subscription_test_charges%rowtype;
begin
  if p_provider_subscription_id is null or p_provider_subscription_id !~ '^sub_[A-Za-z0-9]+$'
     or p_provider_plan_id is null or p_provider_plan_id !~ '^plan_[A-Za-z0-9]+$'
     or p_provider_invoice_id is null or p_provider_invoice_id !~ '^inv_[A-Za-z0-9]+$'
     or p_provider_payment_id is null or p_provider_payment_id !~ '^pay_[A-Za-z0-9]+$'
     or p_period_start is null or p_period_end<=p_period_start
     or p_amount_paise is null or p_amount_paise<=0 or p_currency is distinct from 'INR' then
    raise exception 'INVALID_TEST_RAZORPAY_SUBSCRIPTION_CHARGE';
  end if;
  select * into v_mapping from studioflow_commercial.razorpay_subscription_mappings
   where environment='test' and provider_subscription_id=p_provider_subscription_id
   for update;
  if not found then raise exception 'SUBSCRIPTION_MAPPING_NOT_FOUND'; end if;
  if v_mapping.provider_plan_id<>p_provider_plan_id then raise exception 'RAZORPAY_SUBSCRIPTION_PLAN_MAPPING_CONFLICT'; end if;
  select * into v_existing from studioflow_commercial.razorpay_subscription_test_charges
   where mapping_id=v_mapping.id and (provider_invoice_id=p_provider_invoice_id or provider_payment_id=p_provider_payment_id) for update;
  if found then
    if v_existing.provider_invoice_id<>p_provider_invoice_id or v_existing.provider_payment_id<>p_provider_payment_id
       or v_existing.amount_paise<>p_amount_paise or v_existing.period_start<>p_period_start
       or v_existing.period_end<>p_period_end then raise exception 'TEST_RAZORPAY_SUBSCRIPTION_CHARGE_CONFLICT'; end if;
    return jsonb_build_object('success',true,'duplicate',true,'environment','test');
  end if;
  if exists(select 1 from studioflow_commercial.razorpay_subscription_test_charges
      where provider_invoice_id=p_provider_invoice_id or provider_payment_id=p_provider_payment_id)
     or exists(select 1 from studioflow_commercial.razorpay_subscription_test_charges
      where mapping_id=v_mapping.id and period_start=p_period_start and period_end=p_period_end) then
    raise exception 'TEST_RAZORPAY_SUBSCRIPTION_PERIOD_CONFLICT';
  end if;
  insert into studioflow_commercial.razorpay_subscription_test_charges(
    mapping_id,environment,provider_invoice_id,provider_payment_id,period_start,
    period_end,amount_paise,currency
  ) values (v_mapping.id,'test',p_provider_invoice_id,p_provider_payment_id,
    p_period_start,p_period_end,p_amount_paise,p_currency) returning * into v_existing;
  return jsonb_build_object('success',true,'duplicate',false,
    'environment','test','charge_id',v_existing.id,'live_subscription_activated',false,
    'live_invoice_issued',false);
end;
$function$;

create or replace function public.record_razorpay_subscription_refund(
  p_environment text,p_provider_subscription_id text,p_provider_refund_id text,
  p_provider_payment_id text,p_amount_paise bigint,p_status text,p_reason text default null
) returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare v_mapping studioflow_commercial.razorpay_subscription_mappings%rowtype;
        v_refund jsonb;
        v_test studioflow_commercial.razorpay_subscription_test_refunds%rowtype;
begin
  if p_environment not in ('live','test') or p_provider_subscription_id is null
     or p_provider_subscription_id !~ '^sub_[A-Za-z0-9]+$'
     or p_provider_refund_id is null or p_provider_refund_id !~ '^rfnd_[A-Za-z0-9]+$'
     or p_provider_payment_id is null or p_provider_payment_id !~ '^pay_[A-Za-z0-9]+$'
     or p_amount_paise is null or p_amount_paise<=0
     or p_status not in ('created','processed','failed') then
    raise exception 'INVALID_RAZORPAY_SUBSCRIPTION_REFUND';
  end if;
  select * into v_mapping from studioflow_commercial.razorpay_subscription_mappings
   where environment=p_environment and provider_subscription_id=p_provider_subscription_id for update;
  if not found then raise exception 'SUBSCRIPTION_MAPPING_NOT_FOUND'; end if;
  if p_environment='live' then
    v_refund:=studioflow_commercial.record_subscription_refund(
      p_provider_refund_id,p_provider_payment_id,p_amount_paise,p_status,p_reason
    );
    return v_refund;
  end if;
  select * into v_test from studioflow_commercial.razorpay_subscription_test_refunds
   where provider_refund_id=p_provider_refund_id for update;
  if found then
    if v_test.provider_payment_id<>p_provider_payment_id or v_test.mapping_id<>v_mapping.id
       or v_test.amount_paise<>p_amount_paise then raise exception 'TEST_RAZORPAY_REFUND_CONFLICT'; end if;
    if v_test.status in ('processed','failed') then return to_jsonb(v_test); end if;
    update studioflow_commercial.razorpay_subscription_test_refunds
       set status=p_status,updated_at=now() where provider_refund_id=p_provider_refund_id returning * into v_test;
  else
    insert into studioflow_commercial.razorpay_subscription_test_refunds(
      provider_refund_id,provider_payment_id,mapping_id,status,amount_paise
    ) values (p_provider_refund_id,p_provider_payment_id,v_mapping.id,p_status,p_amount_paise)
    returning * into v_test;
  end if;
  return to_jsonb(v_test);
end;
$function$;

create or replace function public.activate_razorpay_subscription_charge(
  p_environment text,p_provider_subscription_id text,p_provider_plan_id text,
  p_provider_invoice_id text,p_provider_payment_id text,p_period_start timestamptz,
  p_period_end timestamptz,p_amount_paise bigint,p_currency text default 'INR'
) returns jsonb language plpgsql security definer set search_path = ''
as $function$
begin
  return studioflow_commercial.activate_razorpay_subscription_charge(
    p_environment,p_provider_subscription_id,p_provider_plan_id,p_provider_invoice_id,
    p_provider_payment_id,p_period_start,p_period_end,p_amount_paise,p_currency
  );
end;
$function$;

-- The internal activation function is never callable directly by API roles.
revoke all on function studioflow_commercial.activate_razorpay_subscription_charge(text,text,text,text,text,timestamptz,timestamptz,bigint,text) from public,anon,authenticated,service_role;
grant execute on function studioflow_commercial.activate_razorpay_subscription_charge(text,text,text,text,text,timestamptz,timestamptz,bigint,text) to service_role;

revoke all on function public.register_razorpay_subscription_mapping(text,text,text,uuid,uuid,uuid,bigint,text) from public,anon,authenticated,service_role;
revoke all on function public.get_razorpay_subscription_mapping(text,text) from public,anon,authenticated,service_role;
revoke all on function public.sync_razorpay_subscription_mapping(text,text,text,text,timestamptz) from public,anon,authenticated,service_role;
revoke all on function public.record_razorpay_subscription_attempt(text,text,text,text,text,bigint,text,text) from public,anon,authenticated,service_role;
revoke all on function public.record_test_razorpay_subscription_charge(text,text,text,text,timestamptz,timestamptz,bigint,text) from public,anon,authenticated,service_role;
revoke all on function public.record_razorpay_subscription_refund(text,text,text,text,bigint,text,text) from public,anon,authenticated,service_role;
revoke all on function public.activate_razorpay_subscription_charge(text,text,text,text,text,timestamptz,timestamptz,bigint,text) from public,anon,authenticated,service_role;

grant execute on function public.register_razorpay_subscription_mapping(text,text,text,uuid,uuid,uuid,bigint,text) to service_role;
grant execute on function public.get_razorpay_subscription_mapping(text,text) to service_role;
grant execute on function public.sync_razorpay_subscription_mapping(text,text,text,text,timestamptz) to service_role;
grant execute on function public.record_razorpay_subscription_attempt(text,text,text,text,text,bigint,text,text) to service_role;
grant execute on function public.record_test_razorpay_subscription_charge(text,text,text,text,timestamptz,timestamptz,bigint,text) to service_role;
grant execute on function public.record_razorpay_subscription_refund(text,text,text,text,bigint,text,text) to service_role;
grant execute on function public.activate_razorpay_subscription_charge(text,text,text,text,text,timestamptz,timestamptz,bigint,text) to service_role;

-- Subscription renewals have no checkout order row, but must still enqueue the
-- same durable, payment-keyed invoice/email work as a first-party capture.
create or replace function studioflow_commercial.queue_subscription_payment_success_email()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_order_id text;
begin
  if new.provider <> 'razorpay' or new.entry_kind <> 'capture' then return new; end if;
  select o.provider_order_id into v_order_id
    from studioflow_commercial.workspace_terms t
    join studioflow_commercial.subscription_orders o
      on o.owner_id=new.owner_id and t.request_key='subscription:'||o.provider_order_id
   where t.id=new.workspace_term_id and t.owner_id=new.owner_id limit 1;
  -- A recurring invoice is independently verified by Razorpay and has no
  -- subscription_orders row. The stable synthetic reference satisfies the
  -- existing queue shape; the email document is resolved by payment id.
  v_order_id:=coalesce(v_order_id,'order_'||substr(new.provider_reference,5));
  insert into public.studioflow_subscription_payment_success_email_jobs(
    payment_id,owner_id,order_id
  ) values(new.provider_reference,new.owner_id,v_order_id)
  on conflict(payment_id) do nothing;
  return new;
end;
$function$;

-- Remove the checkout-order inner join for success-email context. Recurring
-- subscription captures use their verified payment and immutable term instead.
create or replace function studioflow_commercial.get_subscription_payment_success_email_context(
  p_provider_payment_id text
) returns jsonb language sql stable security definer set search_path = ''
as $function$
  select jsonb_build_object(
    'owner_id',e.owner_id,'workspace_term_id',term.id,
    'provider_payment_id',e.provider_reference,
    'provider_order_id',coalesce(o.provider_order_id,'order_'||substr(e.provider_reference,5)),
    'amount_paise',e.amount_paise,'currency',e.currency,'payment_at',e.verified_at,
    'plan_key',plan.plan_key,'billing_period',plan.billing_period,
    'starts_at',term.starts_at,'ends_at',term.ends_at,'entitlements',plan.entitlements,
    'recipient_email',coalesce(nullif(lower(btrim(u.email)),''),nullif(lower(btrim(profile.email)),'')),
    'recipient_name',coalesce(nullif(btrim(profile.full_name),''),nullif(btrim(profile.salon_name),''),nullif(btrim(billing.legal_name),''),'there')
  )
  from studioflow_commercial.subscription_payment_events e
  join studioflow_commercial.workspace_terms term on term.id=e.workspace_term_id and term.owner_id=e.owner_id
  join studioflow_commercial.plan_versions plan on plan.id=term.plan_version_id
  left join studioflow_commercial.subscription_orders o
    on o.owner_id=e.owner_id and o.provider_payment_id=e.provider_reference
   and o.workspace_term_id=term.id and o.status='captured'
  left join auth.users u on u.id=e.owner_id
  left join lateral (
    select p.full_name,p.salon_name,p.email from public.profiles p
     where p.user_id=e.owner_id or p.id=e.owner_id
     order by (p.user_id=e.owner_id) desc limit 1
  ) profile on true
  left join studioflow_commercial.billing_profiles billing on billing.owner_id=e.owner_id
  where e.provider='razorpay' and e.provider_reference=p_provider_payment_id
    and e.entry_kind='capture'
  limit 1
$function$;

commit;

-- ===== END supabase/migrations/20261211110000_razorpay_subscription_event_processing.sql =====

-- ===== BEGIN supabase/migrations/20261211113000_subscription_webhook_dispatch_claims.sql =====
-- Reconcile the durable webhook tables with the existing tokenized dispatch
-- queue and expose one claim/finalize/retry protocol for Live and Test events.
begin;

alter table studioflow_commercial.subscription_webhook_events
  add column if not exists retry_count integer,
  add column if not exists next_retry_at timestamptz,
  add column if not exists dispatch_status text,
  add column if not exists dispatch_token uuid,
  add column if not exists dispatch_expires_at timestamptz,
  add column if not exists dispatch_error text,
  add column if not exists dispatch_completed_at timestamptz,
  add column if not exists last_dispatch_at timestamptz,
  add column if not exists processing_result jsonb;
alter table studioflow_commercial.subscription_test_webhook_events
  add column if not exists retry_count integer,
  add column if not exists next_retry_at timestamptz,
  add column if not exists dispatch_status text,
  add column if not exists dispatch_token uuid,
  add column if not exists dispatch_expires_at timestamptz,
  add column if not exists dispatch_error text,
  add column if not exists dispatch_completed_at timestamptz,
  add column if not exists last_dispatch_at timestamptz,
  add column if not exists processing_result jsonb;

update studioflow_commercial.subscription_webhook_events
   set retry_count=coalesce(retry_count,0),
       dispatch_status=case when dispatch_status is null or dispatch_status='legacy'
         then case when status='processed' then 'completed'
                   when raw_payload is null then 'legacy'
                   when status='failed' then 'retry' else 'queued' end
         else dispatch_status end,
       next_retry_at=case when raw_payload is not null and status<>'processed'
                          then coalesce(next_retry_at,clock_timestamp()) else next_retry_at end;
update studioflow_commercial.subscription_test_webhook_events
   set retry_count=coalesce(retry_count,0),
       dispatch_status=case when dispatch_status is null or dispatch_status='legacy'
         then case when status='processed' then 'completed'
                   when raw_payload is null then 'legacy'
                   when status='failed' then 'retry' else 'queued' end
         else dispatch_status end,
       next_retry_at=case when raw_payload is not null and status<>'processed'
                          then coalesce(next_retry_at,clock_timestamp()) else next_retry_at end;

alter table studioflow_commercial.subscription_webhook_events
  alter column retry_count set default 0,
  alter column retry_count set not null,
  alter column dispatch_status set default 'queued',
  alter column dispatch_status set not null;
alter table studioflow_commercial.subscription_test_webhook_events
  alter column retry_count set default 0,
  alter column retry_count set not null,
  alter column dispatch_status set default 'queued',
  alter column dispatch_status set not null;

DO $constraints$
declare v_table text; v_name text;
begin
  foreach v_table in array array['subscription_webhook_events','subscription_test_webhook_events'] loop
    v_name:=v_table||'_retry_count_check';
    if not exists(select 1 from pg_constraint where conrelid=('studioflow_commercial.'||v_table)::regclass and conname=v_name) then
      execute format('alter table studioflow_commercial.%I add constraint %I check (retry_count>=0)',v_table,v_name);
    end if;
    v_name:=v_table||'_dispatch_status_check';
    if not exists(select 1 from pg_constraint where conrelid=('studioflow_commercial.'||v_table)::regclass and conname=v_name) then
      execute format('alter table studioflow_commercial.%I add constraint %I check (dispatch_status in (''legacy'',''queued'',''processing'',''retry'',''completed'',''dead_letter'',''review''))',v_table,v_name);
    end if;
  end loop;
end;
$constraints$;

create index if not exists subscription_webhook_dispatch_due_idx
  on studioflow_commercial.subscription_webhook_events(dispatch_status,next_retry_at,received_at)
  where raw_payload is not null;
create index if not exists subscription_test_webhook_dispatch_due_idx
  on studioflow_commercial.subscription_test_webhook_events(dispatch_status,next_retry_at,received_at)
  where raw_payload is not null;

-- Reconcile the already provisioned one-minute Cron dispatcher with the actual
-- Edge Function slug, worker action, and header. Keep the existing schedule
-- untouched; Phase 07 owns activation and secret provisioning.
create or replace function studioflow_commercial.dispatch_subscription_webhook_worker()
returns void language plpgsql security definer set search_path = ''
as $function$
declare v_token text; v_pending boolean;
begin
  select exists (
    select 1 from studioflow_commercial.subscription_webhook_events
     where raw_payload is not null
       and ((dispatch_status in ('queued','retry') and coalesce(next_retry_at,clock_timestamp()) <= clock_timestamp())
         or (dispatch_status='processing' and dispatch_expires_at <= clock_timestamp()))
    union all
    select 1 from studioflow_commercial.subscription_test_webhook_events
     where raw_payload is not null
       and ((dispatch_status in ('queued','retry') and coalesce(next_retry_at,clock_timestamp()) <= clock_timestamp())
         or (dispatch_status='processing' and dispatch_expires_at <= clock_timestamp()))
  ) into v_pending;
  if not v_pending then return; end if;

  select decrypted_secret into v_token
    from vault.decrypted_secrets
   where name='studioflow_subscription_webhook_worker'
   limit 1;
  if v_token is null or length(v_token)<32 then
    raise warning 'SUBSCRIPTION_WEBHOOK_WORKER_NOT_CONFIGURED';
    return;
  end if;

  perform net.http_post(
    url := 'https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/studioflow-subscriptions',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'x-subscription-webhook-worker-token',v_token
    ),
    body := jsonb_build_object('action','process_subscription_webhook_events'),
    timeout_milliseconds := 120000
  );
end;
$function$;
revoke all on function studioflow_commercial.dispatch_subscription_webhook_worker() from public,anon,authenticated,service_role;
grant execute on function studioflow_commercial.dispatch_subscription_webhook_worker() to postgres;

-- No-side-effect Phase 07 probe. It posts only the Vault-held credential to
-- the Edge Function's token-check action; callers receive a request ID, never
-- the credential. Check net._http_response.status_code/body for HTTP 200 and
-- {"authorized":true} before relying on the active Cron schedule.
create or replace function studioflow_commercial.verify_subscription_webhook_worker_token()
returns bigint language plpgsql security definer set search_path = ''
as $verify$
declare v_token text; v_request_id bigint;
begin
  select decrypted_secret into v_token
    from vault.decrypted_secrets
   where name='studioflow_subscription_webhook_worker'
   limit 1;
  if v_token is null or length(v_token)<32 then
    raise exception 'SUBSCRIPTION_WEBHOOK_WORKER_VAULT_SECRET_MISSING';
  end if;
  select net.http_post(
    url := 'https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/studioflow-subscriptions',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'x-subscription-webhook-worker-token',v_token
    ),
    body := jsonb_build_object('action','verify_subscription_webhook_worker_token'),
    timeout_milliseconds := 10000
  ) into v_request_id;
  return v_request_id;
end;
$verify$;
revoke all on function studioflow_commercial.verify_subscription_webhook_worker_token() from public,anon,authenticated,service_role;
grant execute on function studioflow_commercial.verify_subscription_webhook_worker_token() to postgres;

-- Preserve the currently deployed unified five-argument ingress RPC during
-- Edge version cutover, but route it through the same validated Live/Test
-- enqueue implementations so there is never a second receipt write path.
create or replace function public.enqueue_subscription_webhook(
  p_mode text,p_event_id text,p_event_type text,p_payload_hash text,p_raw_payload text
) returns jsonb language plpgsql security definer set search_path = ''
as $compat$
begin
  if p_mode='live' then
    return public.enqueue_subscription_webhook(p_event_id,p_event_type,p_payload_hash,p_raw_payload);
  elsif p_mode='test' then
    return public.enqueue_subscription_test_webhook(p_event_id,p_event_type,p_payload_hash,p_raw_payload);
  end if;
  raise exception 'INVALID_GATEWAY_MODE';
end;
$compat$;
revoke all on function public.enqueue_subscription_webhook(text,text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.enqueue_subscription_webhook(text,text,text,text,text) to service_role;

create or replace function public.claim_subscription_webhook_dispatch(p_mode text)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare v_table regclass; v_job record; v_token uuid:=gen_random_uuid();
begin
  if p_mode='live' then
    v_table:='studioflow_commercial.subscription_webhook_events'::regclass;
  elsif p_mode='test' then
    v_table:='studioflow_commercial.subscription_test_webhook_events'::regclass;
  else raise exception 'INVALID_GATEWAY_MODE'; end if;

  execute format(
    'update %s set dispatch_status=''dead_letter'',dispatch_error=''RETRY_LIMIT_EXCEEDED'',dispatch_token=null,dispatch_expires_at=null,next_retry_at=null,status=''failed'',last_error=''RETRY_LIMIT_EXCEEDED'' where raw_payload is not null and retry_count>=20 and (dispatch_status in (''queued'',''retry'') or (dispatch_status=''processing'' and dispatch_expires_at<=clock_timestamp()))',
    v_table
  );
  execute format(
    'with candidate as (select id from %s where raw_payload is not null and retry_count<20 and ((dispatch_status in (''queued'',''retry'') and coalesce(next_retry_at,clock_timestamp())<=clock_timestamp()) or (dispatch_status=''processing'' and dispatch_expires_at<=clock_timestamp())) order by next_retry_at nulls first,received_at,id for update skip locked limit 1) update %s e set status=''processing'',attempts=e.attempts+1,claimed_at=clock_timestamp(),dispatch_status=''processing'',dispatch_token=$1,dispatch_expires_at=clock_timestamp()+interval ''10 minutes'',last_dispatch_at=clock_timestamp(),retry_count=e.retry_count+1,last_error=null,dispatch_error=null from candidate c where e.id=c.id returning e.id,e.provider_event_id,e.event_type,e.payload_sha256,e.raw_payload,e.retry_count,e.dispatch_token,e.status',
    v_table,v_table
  ) into v_job using v_token;
  if v_job.id is null then return null; end if;
  return to_jsonb(v_job);
end;
$function$;

create or replace function public.finish_subscription_webhook_dispatch(
  p_mode text,p_id uuid,p_dispatch_token uuid,p_result text,p_error text,p_processing_result jsonb
) returns boolean language plpgsql security definer set search_path = ''
as $function$
declare v_table regclass; v_affected integer; v_error text;
begin
  if p_mode='live' then
    v_table:='studioflow_commercial.subscription_webhook_events'::regclass;
  elsif p_mode='test' then
    v_table:='studioflow_commercial.subscription_test_webhook_events'::regclass;
  else raise exception 'INVALID_GATEWAY_MODE'; end if;
  if p_id is null or p_dispatch_token is null or p_result is null or p_result not in ('completed','retry','dead_letter','review')
     or (p_result='completed' and jsonb_typeof(p_processing_result) is distinct from 'object') then
    raise exception 'INVALID_WEBHOOK_DISPATCH_FINISH';
  end if;
  v_error:=case when p_error is null then null
    when p_error ~ '^[A-Z0-9_:-]{1,120}$' then p_error else 'WEBHOOK_PROCESSING_FAILED' end;
  execute format(
    'update %s set dispatch_status=case when $3=''retry'' and retry_count>=20 then ''dead_letter'' else $3 end,dispatch_error=case when $3=''completed'' then null else $4 end,dispatch_completed_at=case when $3=''completed'' then clock_timestamp() else null end,processing_result=case when $3=''completed'' then $5 else null end,next_retry_at=case when $3=''retry'' and retry_count<20 then clock_timestamp()+make_interval(secs=>least(3600,(30*power(2,least(retry_count,7)))::integer)) else null end,dispatch_token=null,dispatch_expires_at=null,status=case when $3=''completed'' then ''processed'' else ''failed'' end,processed_at=case when $3=''completed'' then clock_timestamp() else null end,last_error=case when $3=''completed'' then null else $4 end where id=$1 and dispatch_token=$2 and dispatch_status=''processing''',
    v_table
  ) using p_id,p_dispatch_token,p_result,v_error,p_processing_result;
  get diagnostics v_affected=row_count;
  return v_affected=1;
end;
$function$;

create table if not exists studioflow_commercial.subscription_webhook_requeue_audit (
  id bigint generated always as identity primary key,
  gateway_mode text not null check(gateway_mode in ('live','test')),
  event_row_id uuid not null,
  provider_event_id text not null,
  requested_by uuid not null,
  reason_code text not null check(reason_code in ('operator_review','provider_recovered','data_reconciled','other')),
  requeued_at timestamptz not null default clock_timestamp()
);
revoke all on studioflow_commercial.subscription_webhook_requeue_audit from public,anon,authenticated,service_role;

create or replace function public.requeue_subscription_webhook(
  p_mode text,p_event_id text,p_actor uuid,p_reason_code text
) returns boolean language plpgsql security definer set search_path = ''
as $function$
declare v_table regclass; v_affected integer; v_event_id uuid;
begin
  if p_mode='live' then
    v_table:='studioflow_commercial.subscription_webhook_events'::regclass;
  elsif p_mode='test' then
    v_table:='studioflow_commercial.subscription_test_webhook_events'::regclass;
  else raise exception 'INVALID_GATEWAY_MODE'; end if;
  if p_actor is null or p_event_id is null or length(p_event_id) not between 4 and 255
     or p_reason_code not in ('operator_review','provider_recovered','data_reconciled','other') then
    raise exception 'INVALID_WEBHOOK_REQUEUE_REQUEST';
  end if;
  execute format(
    'update %s set dispatch_status=''queued'',retry_count=0,next_retry_at=clock_timestamp(),dispatch_error=null,dispatch_token=null,dispatch_expires_at=null,status=''received'',last_error=null,processed_at=null,processing_result=null where provider=''razorpay'' and provider_event_id=$1 and raw_payload is not null and dispatch_status in (''retry'',''dead_letter'',''review'') returning id',
    v_table
  ) into v_event_id using p_event_id;
  get diagnostics v_affected=row_count;
  if v_affected=1 then
    insert into studioflow_commercial.subscription_webhook_requeue_audit(
      gateway_mode,event_row_id,provider_event_id,requested_by,reason_code
    ) values(p_mode,v_event_id,p_event_id,p_actor,p_reason_code);
  end if;
  return v_affected=1;
end;
$function$;

-- The tokenized dispatcher is the sole worker claim/finalization path. Keep the
-- durable receipt RPCs, but disable the older tokenless claim/finalize grants.
revoke all on function public.claim_subscription_webhook_events(integer) from public,anon,authenticated,service_role;
revoke all on function public.claim_subscription_test_webhook_events(integer) from public,anon,authenticated,service_role;
DO $revoke_legacy_webhook_paths$ declare v_signature text;
begin
  foreach v_signature in array array[
    'public.claim_subscription_webhook_event(text,text,text)',
    'public.claim_subscription_test_webhook_event(text,text,text)',
    'public.finish_subscription_webhook_event(text,boolean,text)',
    'public.finish_subscription_test_webhook_event(text,boolean,text)',
    'studioflow_commercial.claim_subscription_webhook_event(text,text,text)',
    'studioflow_commercial.claim_subscription_test_webhook_event(text,text,text)',
    'studioflow_commercial.finish_subscription_webhook_event(text,boolean,text)',
    'studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text)',
    'public.requeue_subscription_webhook(text,text)'
  ] loop
    if to_regprocedure(v_signature) is not null then
      execute format('revoke all on function %s from public,anon,authenticated,service_role',v_signature);
    end if;
  end loop;
end $revoke_legacy_webhook_paths$;
revoke all on function studioflow_commercial.claim_subscription_webhook_events(integer) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.claim_subscription_test_webhook_events(integer) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.finish_subscription_webhook_event(text,boolean,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text) from public,anon,authenticated,service_role;
revoke all on function public.claim_subscription_webhook_dispatch(text) from public,anon,authenticated,service_role;
-- Preserve the existing token-bound five-argument dispatcher API for deployed
-- callers; it delegates to the same atomic finalizer and records only a safe
-- completion summary. The new worker uses the six-argument result-aware form.
create or replace function public.finish_subscription_webhook_dispatch(
  p_mode text,p_id uuid,p_dispatch_token uuid,p_result text,p_error text default null
) returns boolean language sql security definer set search_path = ''
as $function$
  select public.finish_subscription_webhook_dispatch(
    p_mode,p_id,p_dispatch_token,p_result,p_error,
    case when p_result='completed' then jsonb_build_object('outcome','completed') else null end
  )
$function$;
revoke all on function public.finish_subscription_webhook_dispatch(text,uuid,uuid,text,text) from public,anon,authenticated,service_role;
revoke all on function public.finish_subscription_webhook_dispatch(text,uuid,uuid,text,text,jsonb) from public,anon,authenticated,service_role;
revoke all on function public.requeue_subscription_webhook(text,text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.claim_subscription_webhook_dispatch(text) to service_role;
grant execute on function public.finish_subscription_webhook_dispatch(text,uuid,uuid,text,text) to service_role;
grant execute on function public.finish_subscription_webhook_dispatch(text,uuid,uuid,text,text,jsonb) to service_role;
grant execute on function public.requeue_subscription_webhook(text,text,uuid,text) to service_role;

commit;

-- ===== END supabase/migrations/20261211113000_subscription_webhook_dispatch_claims.sql =====

-- ===== BEGIN supabase/migrations/20261211114000_subscription_webhook_queue_operations.sql =====
begin;

-- The existing dispatch queue is the only processing path. A verified
-- redelivery can make a historical row without a retained body claimable.
create or replace function studioflow_commercial.validate_subscription_webhook_receipt()
returns trigger language plpgsql set search_path = '' as $function$
begin
  if new.raw_payload is not null then
    if new.payload_sha256 is distinct from encode(sha256(convert_to(new.raw_payload, 'UTF8')), 'hex') then
      raise exception 'INVALID_WEBHOOK_PAYLOAD_HASH';
    end if;
    if tg_op = 'UPDATE' and old.raw_payload is null and new.dispatch_status = 'legacy'
       and new.status <> 'processed' then
      new.dispatch_status := 'queued';
      new.next_retry_at := clock_timestamp();
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists validate_subscription_webhook_receipt on studioflow_commercial.subscription_webhook_events;
create trigger validate_subscription_webhook_receipt
  before insert or update of raw_payload, payload_sha256 on studioflow_commercial.subscription_webhook_events
  for each row execute function studioflow_commercial.validate_subscription_webhook_receipt();

drop trigger if exists validate_subscription_webhook_receipt on studioflow_commercial.subscription_test_webhook_events;
create trigger validate_subscription_webhook_receipt
  before insert or update of raw_payload, payload_sha256 on studioflow_commercial.subscription_test_webhook_events
  for each row execute function studioflow_commercial.validate_subscription_webhook_receipt();

create or replace function studioflow_commercial.subscription_webhook_table(p_test boolean)
returns regclass language sql immutable strict set search_path = '' as $$
  select case when p_test then 'studioflow_commercial.subscription_test_webhook_events'::regclass
              else 'studioflow_commercial.subscription_webhook_events'::regclass end
$$;

-- One body is queued only once per gateway, even if redelivery has a new
-- event header. Serialize this lookup with the existing durable write.
create index if not exists subscription_webhook_body_hash_idx
  on studioflow_commercial.subscription_webhook_events (payload_sha256);
create index if not exists subscription_test_webhook_body_hash_idx
  on studioflow_commercial.subscription_test_webhook_events (payload_sha256);

create or replace function studioflow_commercial.enqueue_distinct_subscription_webhook(
  p_test boolean, p_id text, p_type text, p_hash text, p_payload text
) returns jsonb language plpgsql security definer set search_path = '' as $function$
declare
  ledger regclass := studioflow_commercial.subscription_webhook_table(p_test);
  existing_status text;
begin
  if ledger is null or p_id is null or length(p_id) not between 4 and 255
     or p_type is null or p_payload is null or p_hash is null
     or p_hash <> encode(sha256(convert_to(p_payload, 'UTF8')), 'hex') then
    raise exception 'INVALID_WEBHOOK_RECEIPT';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(ledger::text || ':' || p_hash, 0));
  -- The canonical enqueue still validates a known event ID against its exact
  -- stored body and fills a missing raw body on historical redelivery.
  execute format('select status from %1$s
    where payload_sha256=$1 and event_type=$2
      and (raw_payload=$3 or (raw_payload is null and dispatch_status=''completed''))
      and not exists (select 1 from %1$s where provider=''razorpay'' and provider_event_id=$4)
    limit 1', ledger)
    into existing_status using p_hash, p_type, p_payload, p_id;
  if existing_status is not null then
    return jsonb_build_object('accepted',true,'duplicate',true,'status',existing_status);
  end if;
  if p_test then
    return studioflow_commercial.enqueue_subscription_test_webhook(p_id,p_type,p_hash,p_payload);
  end if;
  return studioflow_commercial.enqueue_subscription_webhook(p_id,p_type,p_hash,p_payload);
end;
$function$;

create or replace function public.enqueue_subscription_webhook(
  p_provider_event_id text,p_event_type text,p_payload_sha256 text,p_raw_payload text
) returns jsonb language sql security invoker set search_path = ''
as $function$ select studioflow_commercial.enqueue_distinct_subscription_webhook(false,$1,$2,$3,$4); $function$;

create or replace function public.enqueue_subscription_test_webhook(
  p_provider_event_id text,p_event_type text,p_payload_sha256 text,p_raw_payload text
) returns jsonb language sql security invoker set search_path = ''
as $function$ select studioflow_commercial.enqueue_distinct_subscription_webhook(true,$1,$2,$3,$4); $function$;

create or replace function public.subscription_webhook_queue_health(p_test boolean)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  event_table regclass := studioflow_commercial.subscription_webhook_table(p_test);
  health jsonb;
begin
  if event_table is null then raise exception 'MODE_REQUIRED'; end if;
  execute format('select jsonb_build_object(
    ''backlog'', count(*) filter (where dispatch_status in (''queued'', ''retry'', ''processing'') and raw_payload is not null),
    ''oldest_pending_seconds'', extract(epoch from now() - min(received_at)
      filter (where dispatch_status in (''queued'', ''retry'', ''processing'') and raw_payload is not null))::bigint,
    ''expired_leases'', count(*) filter (where dispatch_status = ''processing'' and dispatch_expires_at <= now()),
    ''dead_letter'', count(*) filter (where dispatch_status in (''dead_letter'', ''review'')),
    ''last_completion'', max(dispatch_completed_at)
  ) from %s', event_table) into health;
  return health;
end
$$;

-- Only successful payloads can be purged, by the database operator using an
-- approved cutoff. Hashes, IDs and timestamps remain for replay protection.
-- No automatic data deletion is scheduled by this migration.
create or replace function studioflow_commercial.purge_processed_subscription_webhook_payloads(
  p_test boolean, p_before timestamptz
) returns integer language plpgsql security invoker set search_path = '' as $$
declare
  event_table regclass := studioflow_commercial.subscription_webhook_table(p_test);
  affected integer;
begin
  if event_table is null or p_before is null or p_before >= now() then
    raise exception 'INVALID_WEBHOOK_RETENTION_CUTOFF';
  end if;
  execute format('with candidate as (select id from %1$s where raw_payload is not null
    and dispatch_status = ''completed'' and dispatch_completed_at < $1 order by dispatch_completed_at, id limit 1000 for update skip locked)
    update %1$s as events set raw_payload = null from candidate where events.id = candidate.id',
    event_table) using p_before;
  get diagnostics affected = row_count;
  return affected;
end
$$;

-- The existing credit-note path uses this series. Preserve the invoice
-- counter and its ACLs while permitting the exact credit-note prefix.
create or replace function studioflow_commercial.reserve_subscription_invoice_number(
  p_prefix text,p_financial_year text
) returns text language plpgsql security definer set search_path to ''
as $function$
declare v_number bigint;
begin
  if p_prefix is null or (p_prefix <> 'NEXORA-CN' and p_prefix !~ '^[A-Z0-9]{2,10}$')
     or p_financial_year is null or p_financial_year !~ '^[0-9]{4}-[0-9]{2}$' then
    raise exception 'INVALID_INVOICE_NUMBER_PREFIX';
  end if;
  insert into studioflow_commercial.subscription_invoice_counters(invoice_prefix,financial_year,last_number)
  values(p_prefix,p_financial_year,1)
  on conflict(invoice_prefix,financial_year) do update
    set last_number=studioflow_commercial.subscription_invoice_counters.last_number+1,
        updated_at=now()
  returning last_number into v_number;
  return p_prefix||'/'||p_financial_year||'/'||lpad(v_number::text,6,'0');
end;
$function$;

create or replace function public.has_subscription_test_refund_capture(
  p_order_id uuid, p_provider_order_id text, p_provider_payment_id text,
  p_owner_id uuid, p_captured_amount bigint
) returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (
    select 1 from studioflow_commercial.subscription_test_orders
    where id = p_order_id and owner_id = p_owner_id and status = 'captured'
      and provider = 'razorpay' and provider_order_id = p_provider_order_id
      and provider_payment_id = p_provider_payment_id and amount_paise = p_captured_amount
      and currency = 'INR'
  );
end
$$;

alter table public.studioflow_transactional_email_outbox
  drop constraint if exists studioflow_transactional_email_outbox_kind_check,
  add constraint studioflow_transactional_email_outbox_kind_check check (kind in (
    'booking_confirmation', 'booking_reminder', 'payment_receipt',
    'subscription_payment_success', 'subscription_webhook_alert'
  ));

create or replace function public.queue_subscription_webhook_alert(p_test boolean, p_recipient text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  health jsonb := public.subscription_webhook_queue_health(p_test);
  environment text := case when p_test then 'test' else 'live' end;
  alert_key text;
  message text;
begin
  if p_recipient is null or length(p_recipient) > 254
    or p_recipient !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  then raise exception 'INVALID_WEBHOOK_ALERT_RECIPIENT'; end if;
  if (health->>'dead_letter')::integer = 0
     and (health->>'expired_leases')::integer = 0
     and coalesce((health->>'oldest_pending_seconds')::bigint, 0) < 900
  then return false; end if;

  -- One alert per mode per UTC day while attention is required. Alert text
  -- contains counts only and uses the existing transactional email retry worker.
  alert_key := 'subscription-webhook-health/' || environment || '/' || (now() at time zone 'UTC')::date;
  message := format('Subscription webhook (%s): queued %s, dead letter %s, expired leases %s. Review Supabase queue health.',
    environment, health->>'backlog', health->>'dead_letter', health->>'expired_leases');
  insert into public.studioflow_transactional_email_outbox
    (event_key, kind, recipient_email, email_payload, status, retryable, next_attempt_at)
    values (alert_key, 'subscription_webhook_alert', lower(p_recipient),
      jsonb_build_object('subject', 'NEXORA subscription webhook needs attention', 'text', message, 'html', '<p>' || message || '</p>'),
      'failed', true, now())
    on conflict (event_key) do nothing;
  return found;
end
$$;

revoke all on function studioflow_commercial.validate_subscription_webhook_receipt(),
  studioflow_commercial.purge_processed_subscription_webhook_payloads(boolean,timestamptz)
  from public, anon, authenticated, service_role;
revoke all on function studioflow_commercial.enqueue_distinct_subscription_webhook(boolean,text,text,text,text),
  studioflow_commercial.subscription_webhook_table(boolean),
  public.subscription_webhook_queue_health(boolean),
  public.has_subscription_test_refund_capture(uuid,text,text,uuid,bigint),
  public.queue_subscription_webhook_alert(boolean,text)
  from public, anon, authenticated, service_role;
grant execute on function studioflow_commercial.enqueue_distinct_subscription_webhook(boolean,text,text,text,text),
  studioflow_commercial.subscription_webhook_table(boolean),
  public.subscription_webhook_queue_health(boolean),
  public.has_subscription_test_refund_capture(uuid,text,text,uuid,bigint),
  public.queue_subscription_webhook_alert(boolean,text) to service_role;

commit;

-- ===== END supabase/migrations/20261211114000_subscription_webhook_queue_operations.sql =====

-- ===== BEGIN supabase/migrations/20261211120000_razorpay_subscription_customer_consent.sql =====
begin;

-- Append-only audit of explicit Test Mode mandate consent and provider setup.
-- No browser role can read or write this table; the verified owner Edge route
-- is the only customer-facing access path. This migration does not touch old
-- orders, payment history, subscription entitlements, or Cron schedules.
create table if not exists studioflow_commercial.razorpay_subscription_consents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.studioflow_accounts(user_id),
  environment text not null check (environment='test'),
  plan_key text not null check (plan_key in ('lite','grow','standard','premium')),
  billing_period text not null check (billing_period in ('days_30','annual')),
  plan_version_id uuid not null references studioflow_commercial.plan_versions(id),
  policy_version_id uuid not null references studioflow_commercial.policy_versions(id),
  provider_plan_id text not null check (provider_plan_id ~ '^plan_[A-Za-z0-9]+$'),
  provider_subscription_id text check (provider_subscription_id is null or provider_subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  amount_paise bigint not null check (amount_paise>0),
  currency text not null default 'INR' check (currency='INR'),
  request_key uuid not null,
  disclosure_version text not null check (length(btrim(disclosure_version)) between 1 and 100),
  consented_by uuid not null references auth.users(id),
  consented_at timestamptz not null default clock_timestamp(),
  consent_snapshot jsonb not null check (jsonb_typeof(consent_snapshot)='object'),
  status text not null default 'consented' check (status in (
    'consented','creating','reconciliation_required','created','authenticated','active',
'pending','halted','paused','resumed','cancel_scheduled','cancelled','completed','expired','failed'
  )),
  provider_status text,
  billing_period_start timestamptz,
  billing_period_end timestamptz,
  cancellation_requested_at timestamptz,
  cancellation_effective_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(owner_id,environment,request_key),
  unique(environment,provider_subscription_id),
  check (billing_period_end is null or billing_period_start is null or billing_period_end>billing_period_start),
  check (cancellation_effective_at is null or billing_period_end is null or cancellation_effective_at=billing_period_end)
);
create index if not exists razorpay_subscription_consents_owner_recent_idx
  on studioflow_commercial.razorpay_subscription_consents(owner_id,created_at desc);
create index if not exists razorpay_subscription_consents_status_idx
  on studioflow_commercial.razorpay_subscription_consents(status,updated_at);
create unique index if not exists razorpay_subscription_consents_one_open_per_owner_idx
  on studioflow_commercial.razorpay_subscription_consents(owner_id,environment)
  where status not in ('cancelled','completed','expired','failed');

create or replace function studioflow_commercial.guard_razorpay_subscription_consent_audit()
returns trigger language plpgsql set search_path = '' as $function$
begin
  if row(new.id,new.owner_id,new.environment,new.plan_key,new.billing_period,new.plan_version_id,
         new.policy_version_id,new.provider_plan_id,new.amount_paise,new.currency,new.request_key,
         new.disclosure_version,new.consented_by,new.consented_at,new.consent_snapshot)
     is distinct from
     row(old.id,old.owner_id,old.environment,old.plan_key,old.billing_period,old.plan_version_id,
         old.policy_version_id,old.provider_plan_id,old.amount_paise,old.currency,old.request_key,
         old.disclosure_version,old.consented_by,old.consented_at,old.consent_snapshot) then
    raise exception 'RECURRING_CONSENT_AUDIT_IMMUTABLE';
  end if;
  return new;
end;
$function$;
drop trigger if exists razorpay_subscription_consent_audit_guard
  on studioflow_commercial.razorpay_subscription_consents;
create trigger razorpay_subscription_consent_audit_guard
  before update on studioflow_commercial.razorpay_subscription_consents
  for each row execute function studioflow_commercial.guard_razorpay_subscription_consent_audit();
alter table studioflow_commercial.razorpay_subscription_consents enable row level security;
revoke all on studioflow_commercial.razorpay_subscription_consents from public,anon,authenticated,service_role;
grant all on studioflow_commercial.razorpay_subscription_consents to service_role;
drop policy if exists razorpay_subscription_consents_service_only on studioflow_commercial.razorpay_subscription_consents;
create policy razorpay_subscription_consents_service_only
  on studioflow_commercial.razorpay_subscription_consents
  for all to service_role using (true) with check (true);

create or replace function public.record_razorpay_subscription_consent(
  p_owner_id uuid,p_environment text,p_plan_key text,p_billing_period text,
  p_provider_plan_id text,p_amount_paise bigint,p_request_key uuid,
  p_disclosure_version text,p_consented boolean,p_consent_snapshot jsonb
) returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare v_plan studioflow_commercial.plan_versions%rowtype;
        v_policy studioflow_commercial.policy_versions%rowtype;
        v_consent studioflow_commercial.razorpay_subscription_consents%rowtype;
        v_duplicate boolean:=false;
begin
  if p_owner_id is null or p_environment is distinct from 'test'
     or p_plan_key not in ('lite','grow','standard','premium')
     or p_billing_period not in ('days_30','annual')
     or p_provider_plan_id is null or p_provider_plan_id !~ '^plan_[A-Za-z0-9]+$'
     or p_amount_paise is null or p_amount_paise<=0 or p_request_key is null
     or p_disclosure_version is null or length(btrim(p_disclosure_version)) not between 1 and 100
     or p_consented is distinct from true or p_consent_snapshot is null
     or jsonb_typeof(p_consent_snapshot) is distinct from 'object'
     or p_consent_snapshot->>'plan_key' is distinct from p_plan_key
     or p_consent_snapshot->>'interval' is distinct from (case when p_billing_period='annual' then 'annual' else 'monthly' end)
     or p_consent_snapshot->>'amount_paise' is distinct from p_amount_paise::text
     or p_consent_snapshot->>'currency' is distinct from 'INR'
     or p_consent_snapshot->>'renewal' is distinct from 'until_cancelled'
     or p_consent_snapshot->>'cancellation' is distinct from 'current_period_end'
     or p_consent_snapshot->>'proration' is distinct from 'none'
     or p_consent_snapshot->>'refund' is distinct from 'none'
     or p_consent_snapshot->>'payment_failure_policy' is distinct from 'razorpay_hosted_only_no_app_retry_or_grace' then
    raise exception 'INVALID_RECURRING_CONSENT';
  end if;
  select * into v_plan from studioflow_commercial.plan_versions
   where plan_key=p_plan_key and billing_period=p_billing_period
     and price_paise=p_amount_paise and currency='INR'
   order by version desc limit 1;
  if not found then raise exception 'RECURRING_PLAN_VERSION_MISMATCH'; end if;
  select * into v_policy from studioflow_commercial.policy_versions
   where policy_key='nexora_subscription' order by version desc limit 1;
  if not found then raise exception 'RECURRING_POLICY_VERSION_MISSING'; end if;
  if not exists(select 1 from public.studioflow_accounts where user_id=p_owner_id)
     or not exists(select 1 from auth.users where id=p_owner_id) then
    raise exception 'RECURRING_OWNER_NOT_FOUND';
  end if;
  if exists(select 1 from studioflow_commercial.razorpay_subscription_consents
      where owner_id=p_owner_id and environment='test' and request_key<>p_request_key
        and status not in ('cancelled','completed','expired','failed')) then
    raise exception 'RECURRING_SUBSCRIPTION_ALREADY_EXISTS';
  end if;

  insert into studioflow_commercial.razorpay_subscription_consents(
    owner_id,environment,plan_key,billing_period,plan_version_id,policy_version_id,
    provider_plan_id,amount_paise,request_key,disclosure_version,consented_by,consent_snapshot
  ) values (
    p_owner_id,'test',p_plan_key,p_billing_period,v_plan.id,v_policy.id,
    p_provider_plan_id,p_amount_paise,p_request_key,p_disclosure_version,p_owner_id,p_consent_snapshot
  ) on conflict(owner_id,environment,request_key) do nothing
  returning * into v_consent;
  if not found then
    v_duplicate:=true;
    select * into v_consent from studioflow_commercial.razorpay_subscription_consents
     where owner_id=p_owner_id and environment='test' and request_key=p_request_key for update;
    if v_consent.plan_key<>p_plan_key or v_consent.billing_period<>p_billing_period
       or v_consent.provider_plan_id<>p_provider_plan_id or v_consent.amount_paise<>p_amount_paise
       or v_consent.disclosure_version<>p_disclosure_version
       or v_consent.consent_snapshot<>p_consent_snapshot then
      raise exception 'RECURRING_CONSENT_IDEMPOTENCY_CONFLICT';
    end if;
  end if;
  return jsonb_build_object('consent_id',v_consent.id,'owner_id',v_consent.owner_id,
    'plan_version_id',v_consent.plan_version_id,'policy_version_id',v_consent.policy_version_id,
    'provider_subscription_id',v_consent.provider_subscription_id,'status',v_consent.status,
    'amount_paise',v_consent.amount_paise,'currency',v_consent.currency,
    'consented_at',v_consent.consented_at,'duplicate',v_duplicate);
end;
$function$;

create or replace function public.claim_razorpay_subscription_creation(p_consent_id uuid,p_owner_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare v_consent studioflow_commercial.razorpay_subscription_consents%rowtype;
begin
  if p_consent_id is null or p_owner_id is null then raise exception 'INVALID_RECURRING_CONSENT_CLAIM'; end if;
  select * into v_consent from studioflow_commercial.razorpay_subscription_consents
   where id=p_consent_id and owner_id=p_owner_id and environment='test' for update;
  if not found then raise exception 'RECURRING_CONSENT_NOT_FOUND'; end if;
  if v_consent.provider_subscription_id is not null then
    return jsonb_build_object('claimed',false,'existing',true,'status',v_consent.status,
      'provider_subscription_id',v_consent.provider_subscription_id);
  end if;
  if v_consent.status<>'consented' then
    return jsonb_build_object('claimed',false,'existing',false,'status',v_consent.status);
  end if;
  update studioflow_commercial.razorpay_subscription_consents
     set status='creating',updated_at=now() where id=v_consent.id returning * into v_consent;
  return jsonb_build_object('claimed',true,'existing',false,'status',v_consent.status,
    'consent_id',v_consent.id,'plan_version_id',v_consent.plan_version_id,
    'policy_version_id',v_consent.policy_version_id);
end;
$function$;

create or replace function public.complete_razorpay_subscription_creation(
  p_consent_id uuid,p_provider_subscription_id text,p_provider_plan_id text,
  p_provider_plan_amount_paise bigint,p_provider_status text,p_provider_updated_at timestamptz
) returns jsonb language plpgsql security definer set search_path = '' as $function$
declare v_consent studioflow_commercial.razorpay_subscription_consents%rowtype;
        v_mapping jsonb;
begin
  if p_consent_id is null or p_provider_subscription_id is null
     or p_provider_subscription_id !~ '^sub_[A-Za-z0-9]+$'
     or p_provider_plan_id is null or p_provider_plan_id !~ '^plan_[A-Za-z0-9]+$'
     or p_provider_status not in ('created','authenticated','active','pending','halted','paused','resumed','cancelled','completed')
     or p_provider_updated_at is null then raise exception 'INVALID_RECURRING_PROVIDER_SUBSCRIPTION'; end if;
  select * into v_consent from studioflow_commercial.razorpay_subscription_consents
   where id=p_consent_id and environment='test' for update;
  if not found then raise exception 'RECURRING_CONSENT_NOT_FOUND'; end if;
  if v_consent.provider_plan_id<>p_provider_plan_id or v_consent.amount_paise<>p_provider_plan_amount_paise
     or v_consent.status not in ('creating','created','authenticated','active','pending','halted','paused','cancel_scheduled') then
    raise exception 'RECURRING_PROVIDER_CONSENT_MISMATCH';
  end if;
  v_mapping:=public.register_razorpay_subscription_mapping(
    'test',p_provider_subscription_id,p_provider_plan_id,v_consent.owner_id,
    v_consent.plan_version_id,v_consent.policy_version_id,p_provider_plan_amount_paise,'INR'
  );
  update studioflow_commercial.razorpay_subscription_consents
     set provider_subscription_id=p_provider_subscription_id,
         provider_status=p_provider_status,
         status=case when p_provider_status in ('created','authenticated','active','pending','halted','paused','cancelled','completed') then p_provider_status else 'created' end,
         updated_at=now()
   where id=v_consent.id returning * into v_consent;
  return jsonb_build_object('consent_id',v_consent.id,'provider_subscription_id',v_consent.provider_subscription_id,
    'status',v_consent.status,'mapping',v_mapping);
end;
$function$;

create or replace function public.update_razorpay_subscription_consent_state(
  p_consent_id uuid,p_status text,p_provider_status text,
  p_period_start timestamptz,p_period_end timestamptz,
  p_cancellation_requested_at timestamptz default null,
  p_cancellation_effective_at timestamptz default null
) returns jsonb language plpgsql security definer set search_path = '' as $function$
declare v_consent studioflow_commercial.razorpay_subscription_consents%rowtype;
begin
  if p_consent_id is null or p_status not in ('created','authenticated','active','pending','halted','paused','resumed','cancel_scheduled','cancelled','completed','expired','failed','reconciliation_required')
     or (p_period_start is not null and p_period_end is not null and p_period_end<=p_period_start)
     or (p_cancellation_effective_at is not null and p_period_end is distinct from p_cancellation_effective_at) then
    raise exception 'INVALID_RECURRING_CONSENT_STATE';
  end if;
  update studioflow_commercial.razorpay_subscription_consents
     set status=p_status,provider_status=left(p_provider_status,40),
         billing_period_start=p_period_start,billing_period_end=p_period_end,
         cancellation_requested_at=coalesce(p_cancellation_requested_at,cancellation_requested_at),
         cancellation_effective_at=coalesce(p_cancellation_effective_at,cancellation_effective_at),updated_at=now()
   where id=p_consent_id and environment='test' and status not in ('cancelled','completed','expired','failed')
   returning * into v_consent;
  if not found then
    select * into v_consent from studioflow_commercial.razorpay_subscription_consents
    where id=p_consent_id and environment='test';
    if not found then raise exception 'RECURRING_CONSENT_NOT_FOUND'; end if;
  end if;
  return jsonb_build_object('consent_id',v_consent.id,'status',v_consent.status,
    'provider_status',v_consent.provider_status,'billing_period_start',v_consent.billing_period_start,
    'billing_period_end',v_consent.billing_period_end,'cancellation_requested_at',v_consent.cancellation_requested_at,
    'cancellation_effective_at',v_consent.cancellation_effective_at);
end;
$function$;

create or replace function public.sync_razorpay_subscription_consent(
  p_environment text,p_provider_subscription_id text,p_provider_plan_id text,
  p_provider_status text,p_period_start timestamptz,p_period_end timestamptz,
  p_cancel_at_period_end boolean
) returns jsonb language plpgsql security definer set search_path = '' as $function$
declare v_consent studioflow_commercial.razorpay_subscription_consents%rowtype;
        v_status text;
        v_cancel_effective timestamptz;
begin
  if p_environment is distinct from 'test' or p_provider_subscription_id is null
     or p_provider_subscription_id !~ '^sub_[A-Za-z0-9]+$'
     or p_provider_plan_id is null or p_provider_plan_id !~ '^plan_[A-Za-z0-9]+$'
     or p_provider_status not in ('created','authenticated','active','pending','halted','paused','resumed','cancelled','completed')
     or (p_period_start is not null and p_period_end is not null and p_period_end<=p_period_start) then
    raise exception 'INVALID_RECURRING_WEBHOOK_CONSENT_STATE';
  end if;
  select * into v_consent from studioflow_commercial.razorpay_subscription_consents
   where environment='test' and provider_subscription_id=p_provider_subscription_id for update;
  if not found then return jsonb_build_object('matched',false); end if;
  if v_consent.provider_plan_id<>p_provider_plan_id then
    raise exception 'RECURRING_PROVIDER_CONSENT_MISMATCH';
  end if;
  -- A late webhook must not reopen a mandate after terminal cancellation.
  if v_consent.status not in ('cancelled','completed','expired','failed') then
    v_status:=case when p_provider_status='resumed' then 'active' else p_provider_status end;
    if p_cancel_at_period_end and v_status not in ('cancelled','completed') then
      v_status:='cancel_scheduled';
    elsif v_consent.status='cancel_scheduled' and v_status not in ('cancelled','completed') then
      v_status:='cancel_scheduled';
    end if;
    v_cancel_effective:=case when v_status='cancel_scheduled' then coalesce(p_period_end,v_consent.billing_period_end) else null end;
    update studioflow_commercial.razorpay_subscription_consents
       set status=v_status,provider_status=left(p_provider_status,40),
           billing_period_start=coalesce(p_period_start,billing_period_start),billing_period_end=coalesce(p_period_end,billing_period_end),
           cancellation_effective_at=v_cancel_effective,updated_at=now()
     where id=v_consent.id returning * into v_consent;
  end if;
  return jsonb_build_object('matched',true,'consent_id',v_consent.id,'status',v_consent.status,
    'billing_period_start',v_consent.billing_period_start,'billing_period_end',v_consent.billing_period_end,
    'cancellation_effective_at',v_consent.cancellation_effective_at);
end;
$function$;

create or replace function public.get_owner_razorpay_subscription_consents(p_owner_id uuid)
returns setof jsonb language sql stable security definer set search_path = '' as $function$
  select jsonb_build_object('consent_id',c.id,'plan_key',c.plan_key,'billing_period',c.billing_period,
    'amount_paise',c.amount_paise,'currency',c.currency,'provider_plan_id',c.provider_plan_id,'status',c.status,'provider_status',c.provider_status,
    'provider_subscription_id',c.provider_subscription_id,'consented_at',c.consented_at,'request_key',c.request_key,
    'billing_period_start',c.billing_period_start,'billing_period_end',c.billing_period_end,
    'cancellation_requested_at',c.cancellation_requested_at,'cancellation_effective_at',c.cancellation_effective_at)
  from studioflow_commercial.razorpay_subscription_consents c
  where c.owner_id=p_owner_id and c.environment='test'
  order by c.created_at desc limit 10;
$function$;

revoke all on function public.record_razorpay_subscription_consent(uuid,text,text,text,text,bigint,uuid,text,boolean,jsonb) from public,anon,authenticated,service_role;
revoke all on function public.claim_razorpay_subscription_creation(uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function public.complete_razorpay_subscription_creation(uuid,text,text,bigint,text,timestamptz) from public,anon,authenticated,service_role;
revoke all on function public.update_razorpay_subscription_consent_state(uuid,text,text,timestamptz,timestamptz,timestamptz,timestamptz) from public,anon,authenticated,service_role;
revoke all on function public.get_owner_razorpay_subscription_consents(uuid) from public,anon,authenticated,service_role;
revoke all on function public.sync_razorpay_subscription_consent(text,text,text,text,timestamptz,timestamptz,boolean) from public,anon,authenticated,service_role;
grant execute on function public.record_razorpay_subscription_consent(uuid,text,text,text,text,bigint,uuid,text,boolean,jsonb) to service_role;
grant execute on function public.claim_razorpay_subscription_creation(uuid,uuid) to service_role;
grant execute on function public.complete_razorpay_subscription_creation(uuid,text,text,bigint,text,timestamptz) to service_role;
grant execute on function public.update_razorpay_subscription_consent_state(uuid,text,text,timestamptz,timestamptz,timestamptz,timestamptz) to service_role;
grant execute on function public.get_owner_razorpay_subscription_consents(uuid) to service_role;
grant execute on function public.sync_razorpay_subscription_consent(text,text,text,text,timestamptz,timestamptz,boolean) to service_role;

commit;

-- ===== END supabase/migrations/20261211120000_razorpay_subscription_customer_consent.sql =====
