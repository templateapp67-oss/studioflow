-- Razorpay TEST Mode uses a separate ledger inside the production project.
-- No TEST payment is allowed to create a workspace term, live payment event, or tax invoice.

create table studioflow_commercial.subscription_test_orders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.studioflow_accounts(user_id) on delete restrict,
  plan_version_id uuid not null references studioflow_commercial.plan_versions(id) on delete restrict,
  policy_version_id uuid not null references studioflow_commercial.policy_versions(id) on delete restrict,
  request_key uuid not null,
  amount_paise bigint not null check (amount_paise > 0),
  currency text not null default 'INR' check (currency = 'INR'),
  provider text not null default 'razorpay' check (provider = 'razorpay'),
  provider_order_id text unique check (provider_order_id is null or provider_order_id ~ '^order_[A-Za-z0-9]+$'),
  provider_payment_id text unique check (provider_payment_id is null or provider_payment_id ~ '^pay_[A-Za-z0-9]+$'),
  status text not null default 'created' check (status in ('created','pending','captured','expired')),
  billing_snapshot jsonb not null check (jsonb_typeof(billing_snapshot) = 'object'),
  provider_creation_claimed_at timestamptz,
  created_at timestamptz not null default now(),
  verified_at timestamptz,
  constraint subscription_test_orders_owner_request_key_key unique (owner_id, request_key)
);

create index subscription_test_orders_owner_created_idx
  on studioflow_commercial.subscription_test_orders(owner_id, created_at desc);

create table studioflow_commercial.subscription_test_payment_attempts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.studioflow_accounts(user_id) on delete restrict,
  order_id uuid not null references studioflow_commercial.subscription_test_orders(id) on delete restrict,
  provider_payment_id text not null unique check (provider_payment_id ~ '^pay_[A-Za-z0-9]+$'),
  status text not null check (status in ('authorized','failed','captured')),
  amount_paise bigint not null check (amount_paise > 0),
  currency text not null default 'INR' check (currency = 'INR'),
  error_code text,
  error_description text,
  created_at timestamptz not null default now()
);

create index subscription_test_payment_attempts_order_idx
  on studioflow_commercial.subscription_test_payment_attempts(order_id, created_at desc);

create table studioflow_commercial.subscription_test_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'razorpay' check (provider = 'razorpay'),
  provider_event_id text not null,
  event_type text not null,
  payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  status text not null default 'received' check (status in ('received','processing','processed','failed')),
  attempts integer not null default 0 check (attempts >= 0),
  claimed_at timestamptz,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  last_error text,
  constraint subscription_test_webhook_events_provider_event_key unique (provider, provider_event_id)
);

create index subscription_test_webhook_events_status_idx
  on studioflow_commercial.subscription_test_webhook_events(status, received_at);

alter table studioflow_commercial.subscription_test_orders enable row level security;
alter table studioflow_commercial.subscription_test_payment_attempts enable row level security;
alter table studioflow_commercial.subscription_test_webhook_events enable row level security;

revoke all on table
  studioflow_commercial.subscription_test_orders,
  studioflow_commercial.subscription_test_payment_attempts,
  studioflow_commercial.subscription_test_webhook_events
from public, anon, authenticated;
grant all on table
  studioflow_commercial.subscription_test_orders,
  studioflow_commercial.subscription_test_payment_attempts,
  studioflow_commercial.subscription_test_webhook_events
to service_role;

-- All test ledger operations are service-role-only RPCs. The authenticated
-- owner is verified in the Edge Function before these functions are called.

create or replace function studioflow_commercial.create_subscription_test_order(
  p_owner uuid, p_plan text, p_period text, p_request_key uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  selected_plan studioflow_commercial.plan_versions%rowtype;
  selected_policy uuid;
  billing_details jsonb;
  existing_order studioflow_commercial.subscription_test_orders%rowtype;
  result jsonb;
begin
  if p_owner is null or p_request_key is null
     or p_plan not in ('lite','grow','standard','premium')
     or p_period not in ('days_30','annual') then
    raise exception 'INVALID_SUBSCRIPTION_TEST_REQUEST';
  end if;

  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'UNSUPPORTED_TRANSACTION_ISOLATION';
  end if;

  perform 1 from public.studioflow_accounts
   where user_id = p_owner for update;
  if not found then raise exception 'WORKSPACE_NOT_FOUND'; end if;

  select * into existing_order
    from studioflow_commercial.subscription_test_orders
   where owner_id = p_owner and request_key = p_request_key;
  if found then
    if not exists (
      select 1 from studioflow_commercial.plan_versions
       where id = existing_order.plan_version_id
         and plan_key = p_plan and billing_period = p_period
    ) then
      raise exception 'REQUEST_KEY_CONFLICT';
    end if;
    return to_jsonb(existing_order);
  end if;

  select * into selected_plan
    from studioflow_commercial.plan_versions
   where plan_key = p_plan
     and billing_period = p_period
     and price_paise > 0
     and entitlements->>'commission_bps' = '0'
   order by version desc
   limit 1;
  if selected_plan.id is null then raise exception 'PLAN_NOT_AVAILABLE'; end if;

  select id into selected_policy
    from studioflow_commercial.policy_versions
   where policy_key = 'nexora_subscription'
     and rules->>'commission_bps' = '0'
   order by version desc
   limit 1;
  if selected_policy is null then raise exception 'SUBSCRIPTION_POLICY_MISSING'; end if;

  select to_jsonb(b) - 'owner_id' into billing_details
    from studioflow_commercial.billing_profiles b
   where b.owner_id = p_owner;
  if billing_details is null then raise exception 'BILLING_PROFILE_REQUIRED'; end if;

  insert into studioflow_commercial.subscription_test_orders(
    owner_id,plan_version_id,policy_version_id,request_key,
    amount_paise,currency,billing_snapshot,status
  ) values (
    p_owner,selected_plan.id,selected_policy,p_request_key,
    selected_plan.price_paise,'INR',billing_details,'created'
  )
  returning to_jsonb(subscription_test_orders.*) into result;

  return result;
end;
$function$;

create or replace function studioflow_commercial.claim_subscription_test_order(
  p_order uuid, p_owner uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  selected_order studioflow_commercial.subscription_test_orders%rowtype;
  was_reclaimed boolean := false;
begin
  select * into selected_order
    from studioflow_commercial.subscription_test_orders
   where id = p_order and owner_id = p_owner
   for update;
  if not found then raise exception 'TEST_ORDER_NOT_FOUND'; end if;

  if selected_order.provider_order_id is not null then
    return jsonb_build_object('claimed',false,'reclaimed',false,'order',to_jsonb(selected_order));
  end if;
  if selected_order.status <> 'created' then raise exception 'INVALID_TEST_ORDER_STATUS'; end if;

  if selected_order.provider_creation_claimed_at is not null then
    if selected_order.provider_creation_claimed_at > clock_timestamp() - interval '2 minutes' then
      return jsonb_build_object('claimed',false,'reclaimed',false,'order',to_jsonb(selected_order));
    end if;
    was_reclaimed := true;
  end if;

  update studioflow_commercial.subscription_test_orders
     set provider_creation_claimed_at = clock_timestamp()
   where id = p_order
   returning * into selected_order;

  return jsonb_build_object('claimed',true,'reclaimed',was_reclaimed,'order',to_jsonb(selected_order));
end;
$function$;

create or replace function studioflow_commercial.bind_subscription_test_order(
  p_order uuid, p_provider_order text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare result studioflow_commercial.subscription_test_orders%rowtype;
begin
  if p_provider_order is null or p_provider_order !~ '^order_[A-Za-z0-9]+$' then
    raise exception 'INVALID_PROVIDER_ORDER';
  end if;

  select * into result
    from studioflow_commercial.subscription_test_orders
   where id = p_order for update;
  if not found then raise exception 'TEST_ORDER_NOT_FOUND'; end if;

  if result.provider_order_id = p_provider_order then return to_jsonb(result); end if;
  if result.provider_order_id is not null or result.status <> 'created' then
    raise exception 'TEST_ORDER_STATE_CONFLICT';
  end if;

  update studioflow_commercial.subscription_test_orders
     set provider_order_id = p_provider_order, status = 'pending'
   where id = p_order returning * into result;
  return to_jsonb(result);
end;
$function$;

create or replace function studioflow_commercial.record_subscription_test_payment_attempt(
  p_owner uuid,
  p_order_id uuid,
  p_provider_order_id text,
  p_provider_payment_id text,
  p_status text,
  p_amount_paise bigint,
  p_currency text default 'INR',
  p_error_code text default null,
  p_error_description text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order studioflow_commercial.subscription_test_orders%rowtype;
  v_attempt studioflow_commercial.subscription_test_payment_attempts%rowtype;
begin
  if p_owner is null
     or p_order_id is null
     or p_provider_order_id is null or p_provider_order_id !~ '^order_[A-Za-z0-9]+     or p_status not in ('authorized','failed','captured')
     or p_amount_paise is null or p_amount_paise <= 0
     or p_currency <> 'INR' then
    raise exception 'INVALID_TEST_PAYMENT_ATTEMPT';
  end if;

  select * into v_order
    from studioflow_commercial.subscription_test_orders
   where id = p_order_id for update;
  if not found or v_order.owner_id <> p_owner
     or v_order.provider <> 'razorpay'
     or v_order.provider_order_id <> p_provider_order_id
     or v_order.amount_paise <> p_amount_paise then
    raise exception 'TEST_SUBSCRIPTION_ORDER_MISMATCH';
  end if;

  if v_order.status = 'captured'
     and v_order.provider_payment_id is distinct from p_provider_payment_id then
    raise exception 'TEST_ORDER_ALREADY_CAPTURED';
  end if;

  if exists (
    select 1 from studioflow_commercial.subscription_test_payment_attempts
     where provider_payment_id = p_provider_payment_id and order_id <> p_order_id
  ) then
    raise exception 'TEST_PAYMENT_REFERENCE_CONFLICT';
  end if;

  insert into studioflow_commercial.subscription_test_payment_attempts(
    owner_id,order_id,provider_payment_id,status,amount_paise,currency,error_code,error_description
  ) values (
    v_order.owner_id,p_order_id,p_provider_payment_id,p_status,p_amount_paise,p_currency,
    nullif(left(coalesce(p_error_code,''),100),''),
    nullif(left(coalesce(p_error_description,''),300),'')
  )
  on conflict(provider_payment_id) do update set
    status = case
      when studioflow_commercial.subscription_test_payment_attempts.status = 'captured'
      then 'captured' else excluded.status end,
    error_code = excluded.error_code,
    error_description = excluded.error_description
  returning * into v_attempt;

  if p_status = 'captured' then
    update studioflow_commercial.subscription_test_orders
       set status = 'captured',
           provider_payment_id = p_provider_payment_id,
           verified_at = coalesce(verified_at,clock_timestamp())
     where id = p_order_id returning * into v_order;
  end if;

  return jsonb_build_object(
    'payment_attempt',to_jsonb(v_attempt),
    'test_order',to_jsonb(v_order),
    'test_payment_recorded',p_status = 'captured',
    'live_subscription_activated',false,
    'live_invoice_issued',false
  );
end;
$function$;

create or replace function studioflow_commercial.claim_subscription_test_webhook_event(
  p_provider_event_id text, p_event_type text, p_payload_sha256 text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare v_row studioflow_commercial.subscription_test_webhook_events%rowtype;
begin
  if p_provider_event_id is null or length(p_provider_event_id) not between 4 and 255
     or p_event_type is null or length(p_event_type) > 100
     or p_payload_sha256 is null or p_payload_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_TEST_WEBHOOK_EVENT';
  end if;

  insert into studioflow_commercial.subscription_test_webhook_events(
    provider,provider_event_id,event_type,payload_sha256,status,attempts,claimed_at
  ) values ('razorpay',p_provider_event_id,p_event_type,p_payload_sha256,'processing',1,clock_timestamp())
  on conflict(provider,provider_event_id) do nothing
  returning * into v_row;

  if found then
    return jsonb_build_object('claimed',true,'duplicate',false,'event',to_jsonb(v_row));
  end if;

  select * into v_row
    from studioflow_commercial.subscription_test_webhook_events
   where provider='razorpay' and provider_event_id=p_provider_event_id
   for update;

  if v_row.payload_sha256 <> p_payload_sha256 or v_row.event_type <> p_event_type then
    raise exception 'TEST_WEBHOOK_EVENT_PAYLOAD_CONFLICT';
  end if;
  if v_row.status = 'processed' then
    return jsonb_build_object('claimed',false,'duplicate',true,'reason','processed');
  end if;
  if v_row.status = 'processing' and v_row.claimed_at > clock_timestamp() - interval '5 minutes' then
    return jsonb_build_object('claimed',false,'duplicate',false,'reason','in_progress');
  end if;

  update studioflow_commercial.subscription_test_webhook_events
     set status='processing',attempts=attempts+1,claimed_at=clock_timestamp(),last_error=null
   where id=v_row.id returning * into v_row;

  return jsonb_build_object('claimed',true,'duplicate',false,'reason','reclaimed','event',to_jsonb(v_row));
end;
$function$;

create or replace function studioflow_commercial.finish_subscription_test_webhook_event(
  p_provider_event_id text, p_processed boolean, p_error text default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update studioflow_commercial.subscription_test_webhook_events
     set status = case when p_processed then 'processed' else 'failed' end,
         processed_at = case when p_processed then clock_timestamp() else null end,
         last_error = case when p_processed then null else left(coalesce(p_error,'PROCESSING_FAILED'),200) end
   where provider='razorpay' and provider_event_id=p_provider_event_id;
  return found;
end;
$function$;

create or replace function public.studioflow_create_subscription_test_order(
  p_owner uuid,p_plan text,p_period text,p_request_key uuid
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.create_subscription_test_order(p_owner,p_plan,p_period,p_request_key); $$;

create or replace function public.studioflow_claim_subscription_test_order(
  p_order uuid,p_owner uuid
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.claim_subscription_test_order(p_order,p_owner); $$;

create or replace function public.studioflow_bind_subscription_test_order(
  p_order uuid,p_provider_order text
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.bind_subscription_test_order(p_order,p_provider_order); $$;

create or replace function public.record_subscription_test_payment_attempt(
  p_owner uuid,p_order_id uuid,p_provider_order_id text,p_provider_payment_id text,p_status text,
  p_amount_paise bigint,p_currency text default 'INR',p_error_code text default null,p_error_description text default null
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.record_subscription_test_payment_attempt(
  p_owner,p_order_id,p_provider_order_id,p_provider_payment_id,p_status,p_amount_paise,p_currency,p_error_code,p_error_description
); $$;

create or replace function public.claim_subscription_test_webhook_event(
  p_provider_event_id text,p_event_type text,p_payload_sha256 text
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.claim_subscription_test_webhook_event(p_provider_event_id,p_event_type,p_payload_sha256); $$;

create or replace function public.finish_subscription_test_webhook_event(
  p_provider_event_id text,p_processed boolean,p_error text default null
) returns boolean language sql security definer set search_path=''
as $$ select studioflow_commercial.finish_subscription_test_webhook_event(p_provider_event_id,p_processed,p_error); $$;

revoke all on function studioflow_commercial.create_subscription_test_order(uuid,text,text,uuid) from public,anon,authenticated;
revoke all on function studioflow_commercial.claim_subscription_test_order(uuid,uuid) from public,anon,authenticated;
revoke all on function studioflow_commercial.bind_subscription_test_order(uuid,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.claim_subscription_test_webhook_event(text,text,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text) from public,anon,authenticated;

grant execute on function studioflow_commercial.create_subscription_test_order(uuid,text,text,uuid) to service_role;
grant execute on function studioflow_commercial.claim_subscription_test_order(uuid,uuid) to service_role;
grant execute on function studioflow_commercial.bind_subscription_test_order(uuid,text) to service_role;
grant execute on function studioflow_commercial.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) to service_role;
grant execute on function studioflow_commercial.claim_subscription_test_webhook_event(text,text,text) to service_role;
grant execute on function studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text) to service_role;

revoke all on function public.studioflow_create_subscription_test_order(uuid,text,text,uuid) from public,anon,authenticated;
revoke all on function public.studioflow_claim_subscription_test_order(uuid,uuid) from public,anon,authenticated;
revoke all on function public.studioflow_bind_subscription_test_order(uuid,text) from public,anon,authenticated;
revoke all on function public.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) from public,anon,authenticated;
revoke all on function public.claim_subscription_test_webhook_event(text,text,text) from public,anon,authenticated;
revoke all on function public.finish_subscription_test_webhook_event(text,boolean,text) from public,anon,authenticated;

grant execute on function public.studioflow_create_subscription_test_order(uuid,text,text,uuid) to service_role;
grant execute on function public.studioflow_claim_subscription_test_order(uuid,uuid) to service_role;
grant execute on function public.studioflow_bind_subscription_test_order(uuid,text) to service_role;
grant execute on function public.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) to service_role;
grant execute on function public.claim_subscription_test_webhook_event(text,text,text) to service_role;
grant execute on function public.finish_subscription_test_webhook_event(text,boolean,text) to service_role;

     or p_provider_payment_id is null or p_provider_payment_id !~ '^pay_[A-Za-z0-9]+
     or p_status not in ('authorized','failed','captured')
     or p_amount_paise is null or p_amount_paise <= 0
     or p_currency <> 'INR' then
    raise exception 'INVALID_TEST_PAYMENT_ATTEMPT';
  end if;

  select * into v_order
    from studioflow_commercial.subscription_test_orders
   where id = p_order_id for update;
  if not found or v_order.owner_id <> p_owner
     or v_order.provider <> 'razorpay'
     or v_order.provider_order_id <> p_provider_order_id
     or v_order.amount_paise <> p_amount_paise then
    raise exception 'TEST_SUBSCRIPTION_ORDER_MISMATCH';
  end if;

  if v_order.status = 'captured'
     and v_order.provider_payment_id is distinct from p_provider_payment_id then
    raise exception 'TEST_ORDER_ALREADY_CAPTURED';
  end if;

  if exists (
    select 1 from studioflow_commercial.subscription_test_payment_attempts
     where provider_payment_id = p_provider_payment_id and order_id <> p_order_id
  ) then
    raise exception 'TEST_PAYMENT_REFERENCE_CONFLICT';
  end if;

  insert into studioflow_commercial.subscription_test_payment_attempts(
    owner_id,order_id,provider_payment_id,status,amount_paise,currency,error_code,error_description
  ) values (
    v_order.owner_id,p_order_id,p_provider_payment_id,p_status,p_amount_paise,p_currency,
    nullif(left(coalesce(p_error_code,''),100),''),
    nullif(left(coalesce(p_error_description,''),300),'')
  )
  on conflict(provider_payment_id) do update set
    status = case
      when studioflow_commercial.subscription_test_payment_attempts.status = 'captured'
      then 'captured' else excluded.status end,
    error_code = excluded.error_code,
    error_description = excluded.error_description
  returning * into v_attempt;

  if p_status = 'captured' then
    update studioflow_commercial.subscription_test_orders
       set status = 'captured',
           provider_payment_id = p_provider_payment_id,
           verified_at = coalesce(verified_at,clock_timestamp())
     where id = p_order_id returning * into v_order;
  end if;

  return jsonb_build_object(
    'payment_attempt',to_jsonb(v_attempt),
    'test_order',to_jsonb(v_order),
    'test_payment_recorded',p_status = 'captured',
    'live_subscription_activated',false,
    'live_invoice_issued',false
  );
end;
$function$;

create or replace function studioflow_commercial.claim_subscription_test_webhook_event(
  p_provider_event_id text, p_event_type text, p_payload_sha256 text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare v_row studioflow_commercial.subscription_test_webhook_events%rowtype;
begin
  if p_provider_event_id is null or length(p_provider_event_id) not between 4 and 255
     or p_event_type is null or length(p_event_type) > 100
     or p_payload_sha256 is null or p_payload_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_TEST_WEBHOOK_EVENT';
  end if;

  insert into studioflow_commercial.subscription_test_webhook_events(
    provider,provider_event_id,event_type,payload_sha256,status,attempts,claimed_at
  ) values ('razorpay',p_provider_event_id,p_event_type,p_payload_sha256,'processing',1,clock_timestamp())
  on conflict(provider,provider_event_id) do nothing
  returning * into v_row;

  if found then
    return jsonb_build_object('claimed',true,'duplicate',false,'event',to_jsonb(v_row));
  end if;

  select * into v_row
    from studioflow_commercial.subscription_test_webhook_events
   where provider='razorpay' and provider_event_id=p_provider_event_id
   for update;

  if v_row.payload_sha256 <> p_payload_sha256 or v_row.event_type <> p_event_type then
    raise exception 'TEST_WEBHOOK_EVENT_PAYLOAD_CONFLICT';
  end if;
  if v_row.status = 'processed' then
    return jsonb_build_object('claimed',false,'duplicate',true,'reason','processed');
  end if;
  if v_row.status = 'processing' and v_row.claimed_at > clock_timestamp() - interval '5 minutes' then
    return jsonb_build_object('claimed',false,'duplicate',false,'reason','in_progress');
  end if;

  update studioflow_commercial.subscription_test_webhook_events
     set status='processing',attempts=attempts+1,claimed_at=clock_timestamp(),last_error=null
   where id=v_row.id returning * into v_row;

  return jsonb_build_object('claimed',true,'duplicate',false,'reason','reclaimed','event',to_jsonb(v_row));
end;
$function$;

create or replace function studioflow_commercial.finish_subscription_test_webhook_event(
  p_provider_event_id text, p_processed boolean, p_error text default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update studioflow_commercial.subscription_test_webhook_events
     set status = case when p_processed then 'processed' else 'failed' end,
         processed_at = case when p_processed then clock_timestamp() else null end,
         last_error = case when p_processed then null else left(coalesce(p_error,'PROCESSING_FAILED'),200) end
   where provider='razorpay' and provider_event_id=p_provider_event_id;
  return found;
end;
$function$;

create or replace function public.studioflow_create_subscription_test_order(
  p_owner uuid,p_plan text,p_period text,p_request_key uuid
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.create_subscription_test_order(p_owner,p_plan,p_period,p_request_key); $$;

create or replace function public.studioflow_claim_subscription_test_order(
  p_order uuid,p_owner uuid
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.claim_subscription_test_order(p_order,p_owner); $$;

create or replace function public.studioflow_bind_subscription_test_order(
  p_order uuid,p_provider_order text
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.bind_subscription_test_order(p_order,p_provider_order); $$;

create or replace function public.record_subscription_test_payment_attempt(
  p_owner uuid,p_order_id uuid,p_provider_order_id text,p_provider_payment_id text,p_status text,
  p_amount_paise bigint,p_currency text default 'INR',p_error_code text default null,p_error_description text default null
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.record_subscription_test_payment_attempt(
  p_owner,p_order_id,p_provider_order_id,p_provider_payment_id,p_status,p_amount_paise,p_currency,p_error_code,p_error_description
); $$;

create or replace function public.claim_subscription_test_webhook_event(
  p_provider_event_id text,p_event_type text,p_payload_sha256 text
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.claim_subscription_test_webhook_event(p_provider_event_id,p_event_type,p_payload_sha256); $$;

create or replace function public.finish_subscription_test_webhook_event(
  p_provider_event_id text,p_processed boolean,p_error text default null
) returns boolean language sql security definer set search_path=''
as $$ select studioflow_commercial.finish_subscription_test_webhook_event(p_provider_event_id,p_processed,p_error); $$;

revoke all on function studioflow_commercial.create_subscription_test_order(uuid,text,text,uuid) from public,anon,authenticated;
revoke all on function studioflow_commercial.claim_subscription_test_order(uuid,uuid) from public,anon,authenticated;
revoke all on function studioflow_commercial.bind_subscription_test_order(uuid,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.claim_subscription_test_webhook_event(text,text,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text) from public,anon,authenticated;

grant execute on function studioflow_commercial.create_subscription_test_order(uuid,text,text,uuid) to service_role;
grant execute on function studioflow_commercial.claim_subscription_test_order(uuid,uuid) to service_role;
grant execute on function studioflow_commercial.bind_subscription_test_order(uuid,text) to service_role;
grant execute on function studioflow_commercial.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) to service_role;
grant execute on function studioflow_commercial.claim_subscription_test_webhook_event(text,text,text) to service_role;
grant execute on function studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text) to service_role;

revoke all on function public.studioflow_create_subscription_test_order(uuid,text,text,uuid) from public,anon,authenticated;
revoke all on function public.studioflow_claim_subscription_test_order(uuid,uuid) from public,anon,authenticated;
revoke all on function public.studioflow_bind_subscription_test_order(uuid,text) from public,anon,authenticated;
revoke all on function public.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) from public,anon,authenticated;
revoke all on function public.claim_subscription_test_webhook_event(text,text,text) from public,anon,authenticated;
revoke all on function public.finish_subscription_test_webhook_event(text,boolean,text) from public,anon,authenticated;

grant execute on function public.studioflow_create_subscription_test_order(uuid,text,text,uuid) to service_role;
grant execute on function public.studioflow_claim_subscription_test_order(uuid,uuid) to service_role;
grant execute on function public.studioflow_bind_subscription_test_order(uuid,text) to service_role;
grant execute on function public.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) to service_role;
grant execute on function public.claim_subscription_test_webhook_event(text,text,text) to service_role;
grant execute on function public.finish_subscription_test_webhook_event(text,boolean,text) to service_role;

     or p_status not in ('authorized','failed','captured')
     or p_amount_paise is null or p_amount_paise <= 0
     or p_currency <> 'INR' then
    raise exception 'INVALID_TEST_PAYMENT_ATTEMPT';
  end if;

  select * into v_order
    from studioflow_commercial.subscription_test_orders
   where id = p_order_id for update;
  if not found or v_order.owner_id <> p_owner
     or v_order.provider <> 'razorpay'
     or v_order.provider_order_id <> p_provider_order_id
     or v_order.amount_paise <> p_amount_paise then
    raise exception 'TEST_SUBSCRIPTION_ORDER_MISMATCH';
  end if;

  if v_order.status = 'captured'
     and v_order.provider_payment_id is distinct from p_provider_payment_id then
    raise exception 'TEST_ORDER_ALREADY_CAPTURED';
  end if;

  if exists (
    select 1 from studioflow_commercial.subscription_test_payment_attempts
     where provider_payment_id = p_provider_payment_id and order_id <> p_order_id
  ) then
    raise exception 'TEST_PAYMENT_REFERENCE_CONFLICT';
  end if;

  insert into studioflow_commercial.subscription_test_payment_attempts(
    owner_id,order_id,provider_payment_id,status,amount_paise,currency,error_code,error_description
  ) values (
    v_order.owner_id,p_order_id,p_provider_payment_id,p_status,p_amount_paise,p_currency,
    nullif(left(coalesce(p_error_code,''),100),''),
    nullif(left(coalesce(p_error_description,''),300),'')
  )
  on conflict(provider_payment_id) do update set
    status = case
      when studioflow_commercial.subscription_test_payment_attempts.status = 'captured'
      then 'captured' else excluded.status end,
    error_code = excluded.error_code,
    error_description = excluded.error_description
  returning * into v_attempt;

  if p_status = 'captured' then
    update studioflow_commercial.subscription_test_orders
       set status = 'captured',
           provider_payment_id = p_provider_payment_id,
           verified_at = coalesce(verified_at,clock_timestamp())
     where id = p_order_id returning * into v_order;
  end if;

  return jsonb_build_object(
    'payment_attempt',to_jsonb(v_attempt),
    'test_order',to_jsonb(v_order),
    'test_payment_recorded',p_status = 'captured',
    'live_subscription_activated',false,
    'live_invoice_issued',false
  );
end;
$function$;

create or replace function studioflow_commercial.claim_subscription_test_webhook_event(
  p_provider_event_id text, p_event_type text, p_payload_sha256 text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare v_row studioflow_commercial.subscription_test_webhook_events%rowtype;
begin
  if p_provider_event_id is null or length(p_provider_event_id) not between 4 and 255
     or p_event_type is null or length(p_event_type) > 100
     or p_payload_sha256 is null or p_payload_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_TEST_WEBHOOK_EVENT';
  end if;

  insert into studioflow_commercial.subscription_test_webhook_events(
    provider,provider_event_id,event_type,payload_sha256,status,attempts,claimed_at
  ) values ('razorpay',p_provider_event_id,p_event_type,p_payload_sha256,'processing',1,clock_timestamp())
  on conflict(provider,provider_event_id) do nothing
  returning * into v_row;

  if found then
    return jsonb_build_object('claimed',true,'duplicate',false,'event',to_jsonb(v_row));
  end if;

  select * into v_row
    from studioflow_commercial.subscription_test_webhook_events
   where provider='razorpay' and provider_event_id=p_provider_event_id
   for update;

  if v_row.payload_sha256 <> p_payload_sha256 or v_row.event_type <> p_event_type then
    raise exception 'TEST_WEBHOOK_EVENT_PAYLOAD_CONFLICT';
  end if;
  if v_row.status = 'processed' then
    return jsonb_build_object('claimed',false,'duplicate',true,'reason','processed');
  end if;
  if v_row.status = 'processing' and v_row.claimed_at > clock_timestamp() - interval '5 minutes' then
    return jsonb_build_object('claimed',false,'duplicate',false,'reason','in_progress');
  end if;

  update studioflow_commercial.subscription_test_webhook_events
     set status='processing',attempts=attempts+1,claimed_at=clock_timestamp(),last_error=null
   where id=v_row.id returning * into v_row;

  return jsonb_build_object('claimed',true,'duplicate',false,'reason','reclaimed','event',to_jsonb(v_row));
end;
$function$;

create or replace function studioflow_commercial.finish_subscription_test_webhook_event(
  p_provider_event_id text, p_processed boolean, p_error text default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update studioflow_commercial.subscription_test_webhook_events
     set status = case when p_processed then 'processed' else 'failed' end,
         processed_at = case when p_processed then clock_timestamp() else null end,
         last_error = case when p_processed then null else left(coalesce(p_error,'PROCESSING_FAILED'),200) end
   where provider='razorpay' and provider_event_id=p_provider_event_id;
  return found;
end;
$function$;

create or replace function public.studioflow_create_subscription_test_order(
  p_owner uuid,p_plan text,p_period text,p_request_key uuid
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.create_subscription_test_order(p_owner,p_plan,p_period,p_request_key); $$;

create or replace function public.studioflow_claim_subscription_test_order(
  p_order uuid,p_owner uuid
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.claim_subscription_test_order(p_order,p_owner); $$;

create or replace function public.studioflow_bind_subscription_test_order(
  p_order uuid,p_provider_order text
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.bind_subscription_test_order(p_order,p_provider_order); $$;

create or replace function public.record_subscription_test_payment_attempt(
  p_owner uuid,p_order_id uuid,p_provider_order_id text,p_provider_payment_id text,p_status text,
  p_amount_paise bigint,p_currency text default 'INR',p_error_code text default null,p_error_description text default null
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.record_subscription_test_payment_attempt(
  p_owner,p_order_id,p_provider_order_id,p_provider_payment_id,p_status,p_amount_paise,p_currency,p_error_code,p_error_description
); $$;

create or replace function public.claim_subscription_test_webhook_event(
  p_provider_event_id text,p_event_type text,p_payload_sha256 text
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.claim_subscription_test_webhook_event(p_provider_event_id,p_event_type,p_payload_sha256); $$;

create or replace function public.finish_subscription_test_webhook_event(
  p_provider_event_id text,p_processed boolean,p_error text default null
) returns boolean language sql security definer set search_path=''
as $$ select studioflow_commercial.finish_subscription_test_webhook_event(p_provider_event_id,p_processed,p_error); $$;

revoke all on function studioflow_commercial.create_subscription_test_order(uuid,text,text,uuid) from public,anon,authenticated;
revoke all on function studioflow_commercial.claim_subscription_test_order(uuid,uuid) from public,anon,authenticated;
revoke all on function studioflow_commercial.bind_subscription_test_order(uuid,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.claim_subscription_test_webhook_event(text,text,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text) from public,anon,authenticated;

grant execute on function studioflow_commercial.create_subscription_test_order(uuid,text,text,uuid) to service_role;
grant execute on function studioflow_commercial.claim_subscription_test_order(uuid,uuid) to service_role;
grant execute on function studioflow_commercial.bind_subscription_test_order(uuid,text) to service_role;
grant execute on function studioflow_commercial.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) to service_role;
grant execute on function studioflow_commercial.claim_subscription_test_webhook_event(text,text,text) to service_role;
grant execute on function studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text) to service_role;

revoke all on function public.studioflow_create_subscription_test_order(uuid,text,text,uuid) from public,anon,authenticated;
revoke all on function public.studioflow_claim_subscription_test_order(uuid,uuid) from public,anon,authenticated;
revoke all on function public.studioflow_bind_subscription_test_order(uuid,text) from public,anon,authenticated;
revoke all on function public.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) from public,anon,authenticated;
revoke all on function public.claim_subscription_test_webhook_event(text,text,text) from public,anon,authenticated;
revoke all on function public.finish_subscription_test_webhook_event(text,boolean,text) from public,anon,authenticated;

grant execute on function public.studioflow_create_subscription_test_order(uuid,text,text,uuid) to service_role;
grant execute on function public.studioflow_claim_subscription_test_order(uuid,uuid) to service_role;
grant execute on function public.studioflow_bind_subscription_test_order(uuid,text) to service_role;
grant execute on function public.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) to service_role;
grant execute on function public.claim_subscription_test_webhook_event(text,text,text) to service_role;
grant execute on function public.finish_subscription_test_webhook_event(text,boolean,text) to service_role;

     or p_status not in ('authorized','failed','captured')
     or p_amount_paise is null or p_amount_paise <= 0
     or p_currency <> 'INR' then
    raise exception 'INVALID_TEST_PAYMENT_ATTEMPT';
  end if;

  select * into v_order
    from studioflow_commercial.subscription_test_orders
   where id = p_order_id for update;
  if not found or v_order.owner_id <> p_owner
     or v_order.provider <> 'razorpay'
     or v_order.provider_order_id <> p_provider_order_id
     or v_order.amount_paise <> p_amount_paise then
    raise exception 'TEST_SUBSCRIPTION_ORDER_MISMATCH';
  end if;

  if v_order.status = 'captured'
     and v_order.provider_payment_id is distinct from p_provider_payment_id then
    raise exception 'TEST_ORDER_ALREADY_CAPTURED';
  end if;

  if exists (
    select 1 from studioflow_commercial.subscription_test_payment_attempts
     where provider_payment_id = p_provider_payment_id and order_id <> p_order_id
  ) then
    raise exception 'TEST_PAYMENT_REFERENCE_CONFLICT';
  end if;

  insert into studioflow_commercial.subscription_test_payment_attempts(
    owner_id,order_id,provider_payment_id,status,amount_paise,currency,error_code,error_description
  ) values (
    v_order.owner_id,p_order_id,p_provider_payment_id,p_status,p_amount_paise,p_currency,
    nullif(left(coalesce(p_error_code,''),100),''),
    nullif(left(coalesce(p_error_description,''),300),'')
  )
  on conflict(provider_payment_id) do update set
    status = case
      when studioflow_commercial.subscription_test_payment_attempts.status = 'captured'
      then 'captured' else excluded.status end,
    error_code = excluded.error_code,
    error_description = excluded.error_description
  returning * into v_attempt;

  if p_status = 'captured' then
    update studioflow_commercial.subscription_test_orders
       set status = 'captured',
           provider_payment_id = p_provider_payment_id,
           verified_at = coalesce(verified_at,clock_timestamp())
     where id = p_order_id returning * into v_order;
  end if;

  return jsonb_build_object(
    'payment_attempt',to_jsonb(v_attempt),
    'test_order',to_jsonb(v_order),
    'test_payment_recorded',p_status = 'captured',
    'live_subscription_activated',false,
    'live_invoice_issued',false
  );
end;
$function$;

create or replace function studioflow_commercial.claim_subscription_test_webhook_event(
  p_provider_event_id text, p_event_type text, p_payload_sha256 text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare v_row studioflow_commercial.subscription_test_webhook_events%rowtype;
begin
  if p_provider_event_id is null or length(p_provider_event_id) not between 4 and 255
     or p_event_type is null or length(p_event_type) > 100
     or p_payload_sha256 is null or p_payload_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_TEST_WEBHOOK_EVENT';
  end if;

  insert into studioflow_commercial.subscription_test_webhook_events(
    provider,provider_event_id,event_type,payload_sha256,status,attempts,claimed_at
  ) values ('razorpay',p_provider_event_id,p_event_type,p_payload_sha256,'processing',1,clock_timestamp())
  on conflict(provider,provider_event_id) do nothing
  returning * into v_row;

  if found then
    return jsonb_build_object('claimed',true,'duplicate',false,'event',to_jsonb(v_row));
  end if;

  select * into v_row
    from studioflow_commercial.subscription_test_webhook_events
   where provider='razorpay' and provider_event_id=p_provider_event_id
   for update;

  if v_row.payload_sha256 <> p_payload_sha256 or v_row.event_type <> p_event_type then
    raise exception 'TEST_WEBHOOK_EVENT_PAYLOAD_CONFLICT';
  end if;
  if v_row.status = 'processed' then
    return jsonb_build_object('claimed',false,'duplicate',true,'reason','processed');
  end if;
  if v_row.status = 'processing' and v_row.claimed_at > clock_timestamp() - interval '5 minutes' then
    return jsonb_build_object('claimed',false,'duplicate',false,'reason','in_progress');
  end if;

  update studioflow_commercial.subscription_test_webhook_events
     set status='processing',attempts=attempts+1,claimed_at=clock_timestamp(),last_error=null
   where id=v_row.id returning * into v_row;

  return jsonb_build_object('claimed',true,'duplicate',false,'reason','reclaimed','event',to_jsonb(v_row));
end;
$function$;

create or replace function studioflow_commercial.finish_subscription_test_webhook_event(
  p_provider_event_id text, p_processed boolean, p_error text default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update studioflow_commercial.subscription_test_webhook_events
     set status = case when p_processed then 'processed' else 'failed' end,
         processed_at = case when p_processed then clock_timestamp() else null end,
         last_error = case when p_processed then null else left(coalesce(p_error,'PROCESSING_FAILED'),200) end
   where provider='razorpay' and provider_event_id=p_provider_event_id;
  return found;
end;
$function$;

create or replace function public.studioflow_create_subscription_test_order(
  p_owner uuid,p_plan text,p_period text,p_request_key uuid
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.create_subscription_test_order(p_owner,p_plan,p_period,p_request_key); $$;

create or replace function public.studioflow_claim_subscription_test_order(
  p_order uuid,p_owner uuid
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.claim_subscription_test_order(p_order,p_owner); $$;

create or replace function public.studioflow_bind_subscription_test_order(
  p_order uuid,p_provider_order text
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.bind_subscription_test_order(p_order,p_provider_order); $$;

create or replace function public.record_subscription_test_payment_attempt(
  p_owner uuid,p_order_id uuid,p_provider_order_id text,p_provider_payment_id text,p_status text,
  p_amount_paise bigint,p_currency text default 'INR',p_error_code text default null,p_error_description text default null
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.record_subscription_test_payment_attempt(
  p_owner,p_order_id,p_provider_order_id,p_provider_payment_id,p_status,p_amount_paise,p_currency,p_error_code,p_error_description
); $$;

create or replace function public.claim_subscription_test_webhook_event(
  p_provider_event_id text,p_event_type text,p_payload_sha256 text
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.claim_subscription_test_webhook_event(p_provider_event_id,p_event_type,p_payload_sha256); $$;

create or replace function public.finish_subscription_test_webhook_event(
  p_provider_event_id text,p_processed boolean,p_error text default null
) returns boolean language sql security definer set search_path=''
as $$ select studioflow_commercial.finish_subscription_test_webhook_event(p_provider_event_id,p_processed,p_error); $$;

revoke all on function studioflow_commercial.create_subscription_test_order(uuid,text,text,uuid) from public,anon,authenticated;
revoke all on function studioflow_commercial.claim_subscription_test_order(uuid,uuid) from public,anon,authenticated;
revoke all on function studioflow_commercial.bind_subscription_test_order(uuid,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.claim_subscription_test_webhook_event(text,text,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text) from public,anon,authenticated;

grant execute on function studioflow_commercial.create_subscription_test_order(uuid,text,text,uuid) to service_role;
grant execute on function studioflow_commercial.claim_subscription_test_order(uuid,uuid) to service_role;
grant execute on function studioflow_commercial.bind_subscription_test_order(uuid,text) to service_role;
grant execute on function studioflow_commercial.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) to service_role;
grant execute on function studioflow_commercial.claim_subscription_test_webhook_event(text,text,text) to service_role;
grant execute on function studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text) to service_role;

revoke all on function public.studioflow_create_subscription_test_order(uuid,text,text,uuid) from public,anon,authenticated;
revoke all on function public.studioflow_claim_subscription_test_order(uuid,uuid) from public,anon,authenticated;
revoke all on function public.studioflow_bind_subscription_test_order(uuid,text) from public,anon,authenticated;
revoke all on function public.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) from public,anon,authenticated;
revoke all on function public.claim_subscription_test_webhook_event(text,text,text) from public,anon,authenticated;
revoke all on function public.finish_subscription_test_webhook_event(text,boolean,text) from public,anon,authenticated;

grant execute on function public.studioflow_create_subscription_test_order(uuid,text,text,uuid) to service_role;
grant execute on function public.studioflow_claim_subscription_test_order(uuid,uuid) to service_role;
grant execute on function public.studioflow_bind_subscription_test_order(uuid,text) to service_role;
grant execute on function public.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) to service_role;
grant execute on function public.claim_subscription_test_webhook_event(text,text,text) to service_role;
grant execute on function public.finish_subscription_test_webhook_event(text,boolean,text) to service_role;

     or p_provider_payment_id is null or p_provider_payment_id !~ '^pay_[A-Za-z0-9]+
     or p_status not in ('authorized','failed','captured')
     or p_amount_paise is null or p_amount_paise <= 0
     or p_currency <> 'INR' then
    raise exception 'INVALID_TEST_PAYMENT_ATTEMPT';
  end if;

  select * into v_order
    from studioflow_commercial.subscription_test_orders
   where id = p_order_id for update;
  if not found or v_order.owner_id <> p_owner
     or v_order.provider <> 'razorpay'
     or v_order.provider_order_id <> p_provider_order_id
     or v_order.amount_paise <> p_amount_paise then
    raise exception 'TEST_SUBSCRIPTION_ORDER_MISMATCH';
  end if;

  if v_order.status = 'captured'
     and v_order.provider_payment_id is distinct from p_provider_payment_id then
    raise exception 'TEST_ORDER_ALREADY_CAPTURED';
  end if;

  if exists (
    select 1 from studioflow_commercial.subscription_test_payment_attempts
     where provider_payment_id = p_provider_payment_id and order_id <> p_order_id
  ) then
    raise exception 'TEST_PAYMENT_REFERENCE_CONFLICT';
  end if;

  insert into studioflow_commercial.subscription_test_payment_attempts(
    owner_id,order_id,provider_payment_id,status,amount_paise,currency,error_code,error_description
  ) values (
    v_order.owner_id,p_order_id,p_provider_payment_id,p_status,p_amount_paise,p_currency,
    nullif(left(coalesce(p_error_code,''),100),''),
    nullif(left(coalesce(p_error_description,''),300),'')
  )
  on conflict(provider_payment_id) do update set
    status = case
      when studioflow_commercial.subscription_test_payment_attempts.status = 'captured'
      then 'captured' else excluded.status end,
    error_code = excluded.error_code,
    error_description = excluded.error_description
  returning * into v_attempt;

  if p_status = 'captured' then
    update studioflow_commercial.subscription_test_orders
       set status = 'captured',
           provider_payment_id = p_provider_payment_id,
           verified_at = coalesce(verified_at,clock_timestamp())
     where id = p_order_id returning * into v_order;
  end if;

  return jsonb_build_object(
    'payment_attempt',to_jsonb(v_attempt),
    'test_order',to_jsonb(v_order),
    'test_payment_recorded',p_status = 'captured',
    'live_subscription_activated',false,
    'live_invoice_issued',false
  );
end;
$function$;

create or replace function studioflow_commercial.claim_subscription_test_webhook_event(
  p_provider_event_id text, p_event_type text, p_payload_sha256 text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare v_row studioflow_commercial.subscription_test_webhook_events%rowtype;
begin
  if p_provider_event_id is null or length(p_provider_event_id) not between 4 and 255
     or p_event_type is null or length(p_event_type) > 100
     or p_payload_sha256 is null or p_payload_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_TEST_WEBHOOK_EVENT';
  end if;

  insert into studioflow_commercial.subscription_test_webhook_events(
    provider,provider_event_id,event_type,payload_sha256,status,attempts,claimed_at
  ) values ('razorpay',p_provider_event_id,p_event_type,p_payload_sha256,'processing',1,clock_timestamp())
  on conflict(provider,provider_event_id) do nothing
  returning * into v_row;

  if found then
    return jsonb_build_object('claimed',true,'duplicate',false,'event',to_jsonb(v_row));
  end if;

  select * into v_row
    from studioflow_commercial.subscription_test_webhook_events
   where provider='razorpay' and provider_event_id=p_provider_event_id
   for update;

  if v_row.payload_sha256 <> p_payload_sha256 or v_row.event_type <> p_event_type then
    raise exception 'TEST_WEBHOOK_EVENT_PAYLOAD_CONFLICT';
  end if;
  if v_row.status = 'processed' then
    return jsonb_build_object('claimed',false,'duplicate',true,'reason','processed');
  end if;
  if v_row.status = 'processing' and v_row.claimed_at > clock_timestamp() - interval '5 minutes' then
    return jsonb_build_object('claimed',false,'duplicate',false,'reason','in_progress');
  end if;

  update studioflow_commercial.subscription_test_webhook_events
     set status='processing',attempts=attempts+1,claimed_at=clock_timestamp(),last_error=null
   where id=v_row.id returning * into v_row;

  return jsonb_build_object('claimed',true,'duplicate',false,'reason','reclaimed','event',to_jsonb(v_row));
end;
$function$;

create or replace function studioflow_commercial.finish_subscription_test_webhook_event(
  p_provider_event_id text, p_processed boolean, p_error text default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update studioflow_commercial.subscription_test_webhook_events
     set status = case when p_processed then 'processed' else 'failed' end,
         processed_at = case when p_processed then clock_timestamp() else null end,
         last_error = case when p_processed then null else left(coalesce(p_error,'PROCESSING_FAILED'),200) end
   where provider='razorpay' and provider_event_id=p_provider_event_id;
  return found;
end;
$function$;

create or replace function public.studioflow_create_subscription_test_order(
  p_owner uuid,p_plan text,p_period text,p_request_key uuid
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.create_subscription_test_order(p_owner,p_plan,p_period,p_request_key); $$;

create or replace function public.studioflow_claim_subscription_test_order(
  p_order uuid,p_owner uuid
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.claim_subscription_test_order(p_order,p_owner); $$;

create or replace function public.studioflow_bind_subscription_test_order(
  p_order uuid,p_provider_order text
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.bind_subscription_test_order(p_order,p_provider_order); $$;

create or replace function public.record_subscription_test_payment_attempt(
  p_owner uuid,p_order_id uuid,p_provider_order_id text,p_provider_payment_id text,p_status text,
  p_amount_paise bigint,p_currency text default 'INR',p_error_code text default null,p_error_description text default null
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.record_subscription_test_payment_attempt(
  p_owner,p_order_id,p_provider_order_id,p_provider_payment_id,p_status,p_amount_paise,p_currency,p_error_code,p_error_description
); $$;

create or replace function public.claim_subscription_test_webhook_event(
  p_provider_event_id text,p_event_type text,p_payload_sha256 text
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.claim_subscription_test_webhook_event(p_provider_event_id,p_event_type,p_payload_sha256); $$;

create or replace function public.finish_subscription_test_webhook_event(
  p_provider_event_id text,p_processed boolean,p_error text default null
) returns boolean language sql security definer set search_path=''
as $$ select studioflow_commercial.finish_subscription_test_webhook_event(p_provider_event_id,p_processed,p_error); $$;

revoke all on function studioflow_commercial.create_subscription_test_order(uuid,text,text,uuid) from public,anon,authenticated;
revoke all on function studioflow_commercial.claim_subscription_test_order(uuid,uuid) from public,anon,authenticated;
revoke all on function studioflow_commercial.bind_subscription_test_order(uuid,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.claim_subscription_test_webhook_event(text,text,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text) from public,anon,authenticated;

grant execute on function studioflow_commercial.create_subscription_test_order(uuid,text,text,uuid) to service_role;
grant execute on function studioflow_commercial.claim_subscription_test_order(uuid,uuid) to service_role;
grant execute on function studioflow_commercial.bind_subscription_test_order(uuid,text) to service_role;
grant execute on function studioflow_commercial.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) to service_role;
grant execute on function studioflow_commercial.claim_subscription_test_webhook_event(text,text,text) to service_role;
grant execute on function studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text) to service_role;

revoke all on function public.studioflow_create_subscription_test_order(uuid,text,text,uuid) from public,anon,authenticated;
revoke all on function public.studioflow_claim_subscription_test_order(uuid,uuid) from public,anon,authenticated;
revoke all on function public.studioflow_bind_subscription_test_order(uuid,text) from public,anon,authenticated;
revoke all on function public.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) from public,anon,authenticated;
revoke all on function public.claim_subscription_test_webhook_event(text,text,text) from public,anon,authenticated;
revoke all on function public.finish_subscription_test_webhook_event(text,boolean,text) from public,anon,authenticated;

grant execute on function public.studioflow_create_subscription_test_order(uuid,text,text,uuid) to service_role;
grant execute on function public.studioflow_claim_subscription_test_order(uuid,uuid) to service_role;
grant execute on function public.studioflow_bind_subscription_test_order(uuid,text) to service_role;
grant execute on function public.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) to service_role;
grant execute on function public.claim_subscription_test_webhook_event(text,text,text) to service_role;
grant execute on function public.finish_subscription_test_webhook_event(text,boolean,text) to service_role;

     or p_status not in ('authorized','failed','captured')
     or p_amount_paise is null or p_amount_paise <= 0
     or p_currency <> 'INR' then
    raise exception 'INVALID_TEST_PAYMENT_ATTEMPT';
  end if;

  select * into v_order
    from studioflow_commercial.subscription_test_orders
   where id = p_order_id for update;
  if not found or v_order.owner_id <> p_owner
     or v_order.provider <> 'razorpay'
     or v_order.provider_order_id <> p_provider_order_id
     or v_order.amount_paise <> p_amount_paise then
    raise exception 'TEST_SUBSCRIPTION_ORDER_MISMATCH';
  end if;

  if v_order.status = 'captured'
     and v_order.provider_payment_id is distinct from p_provider_payment_id then
    raise exception 'TEST_ORDER_ALREADY_CAPTURED';
  end if;

  if exists (
    select 1 from studioflow_commercial.subscription_test_payment_attempts
     where provider_payment_id = p_provider_payment_id and order_id <> p_order_id
  ) then
    raise exception 'TEST_PAYMENT_REFERENCE_CONFLICT';
  end if;

  insert into studioflow_commercial.subscription_test_payment_attempts(
    owner_id,order_id,provider_payment_id,status,amount_paise,currency,error_code,error_description
  ) values (
    v_order.owner_id,p_order_id,p_provider_payment_id,p_status,p_amount_paise,p_currency,
    nullif(left(coalesce(p_error_code,''),100),''),
    nullif(left(coalesce(p_error_description,''),300),'')
  )
  on conflict(provider_payment_id) do update set
    status = case
      when studioflow_commercial.subscription_test_payment_attempts.status = 'captured'
      then 'captured' else excluded.status end,
    error_code = excluded.error_code,
    error_description = excluded.error_description
  returning * into v_attempt;

  if p_status = 'captured' then
    update studioflow_commercial.subscription_test_orders
       set status = 'captured',
           provider_payment_id = p_provider_payment_id,
           verified_at = coalesce(verified_at,clock_timestamp())
     where id = p_order_id returning * into v_order;
  end if;

  return jsonb_build_object(
    'payment_attempt',to_jsonb(v_attempt),
    'test_order',to_jsonb(v_order),
    'test_payment_recorded',p_status = 'captured',
    'live_subscription_activated',false,
    'live_invoice_issued',false
  );
end;
$function$;

create or replace function studioflow_commercial.claim_subscription_test_webhook_event(
  p_provider_event_id text, p_event_type text, p_payload_sha256 text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare v_row studioflow_commercial.subscription_test_webhook_events%rowtype;
begin
  if p_provider_event_id is null or length(p_provider_event_id) not between 4 and 255
     or p_event_type is null or length(p_event_type) > 100
     or p_payload_sha256 is null or p_payload_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_TEST_WEBHOOK_EVENT';
  end if;

  insert into studioflow_commercial.subscription_test_webhook_events(
    provider,provider_event_id,event_type,payload_sha256,status,attempts,claimed_at
  ) values ('razorpay',p_provider_event_id,p_event_type,p_payload_sha256,'processing',1,clock_timestamp())
  on conflict(provider,provider_event_id) do nothing
  returning * into v_row;

  if found then
    return jsonb_build_object('claimed',true,'duplicate',false,'event',to_jsonb(v_row));
  end if;

  select * into v_row
    from studioflow_commercial.subscription_test_webhook_events
   where provider='razorpay' and provider_event_id=p_provider_event_id
   for update;

  if v_row.payload_sha256 <> p_payload_sha256 or v_row.event_type <> p_event_type then
    raise exception 'TEST_WEBHOOK_EVENT_PAYLOAD_CONFLICT';
  end if;
  if v_row.status = 'processed' then
    return jsonb_build_object('claimed',false,'duplicate',true,'reason','processed');
  end if;
  if v_row.status = 'processing' and v_row.claimed_at > clock_timestamp() - interval '5 minutes' then
    return jsonb_build_object('claimed',false,'duplicate',false,'reason','in_progress');
  end if;

  update studioflow_commercial.subscription_test_webhook_events
     set status='processing',attempts=attempts+1,claimed_at=clock_timestamp(),last_error=null
   where id=v_row.id returning * into v_row;

  return jsonb_build_object('claimed',true,'duplicate',false,'reason','reclaimed','event',to_jsonb(v_row));
end;
$function$;

create or replace function studioflow_commercial.finish_subscription_test_webhook_event(
  p_provider_event_id text, p_processed boolean, p_error text default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update studioflow_commercial.subscription_test_webhook_events
     set status = case when p_processed then 'processed' else 'failed' end,
         processed_at = case when p_processed then clock_timestamp() else null end,
         last_error = case when p_processed then null else left(coalesce(p_error,'PROCESSING_FAILED'),200) end
   where provider='razorpay' and provider_event_id=p_provider_event_id;
  return found;
end;
$function$;

create or replace function public.studioflow_create_subscription_test_order(
  p_owner uuid,p_plan text,p_period text,p_request_key uuid
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.create_subscription_test_order(p_owner,p_plan,p_period,p_request_key); $$;

create or replace function public.studioflow_claim_subscription_test_order(
  p_order uuid,p_owner uuid
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.claim_subscription_test_order(p_order,p_owner); $$;

create or replace function public.studioflow_bind_subscription_test_order(
  p_order uuid,p_provider_order text
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.bind_subscription_test_order(p_order,p_provider_order); $$;

create or replace function public.record_subscription_test_payment_attempt(
  p_owner uuid,p_order_id uuid,p_provider_order_id text,p_provider_payment_id text,p_status text,
  p_amount_paise bigint,p_currency text default 'INR',p_error_code text default null,p_error_description text default null
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.record_subscription_test_payment_attempt(
  p_owner,p_order_id,p_provider_order_id,p_provider_payment_id,p_status,p_amount_paise,p_currency,p_error_code,p_error_description
); $$;

create or replace function public.claim_subscription_test_webhook_event(
  p_provider_event_id text,p_event_type text,p_payload_sha256 text
) returns jsonb language sql security definer set search_path=''
as $$ select studioflow_commercial.claim_subscription_test_webhook_event(p_provider_event_id,p_event_type,p_payload_sha256); $$;

create or replace function public.finish_subscription_test_webhook_event(
  p_provider_event_id text,p_processed boolean,p_error text default null
) returns boolean language sql security definer set search_path=''
as $$ select studioflow_commercial.finish_subscription_test_webhook_event(p_provider_event_id,p_processed,p_error); $$;

revoke all on function studioflow_commercial.create_subscription_test_order(uuid,text,text,uuid) from public,anon,authenticated;
revoke all on function studioflow_commercial.claim_subscription_test_order(uuid,uuid) from public,anon,authenticated;
revoke all on function studioflow_commercial.bind_subscription_test_order(uuid,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.claim_subscription_test_webhook_event(text,text,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text) from public,anon,authenticated;

grant execute on function studioflow_commercial.create_subscription_test_order(uuid,text,text,uuid) to service_role;
grant execute on function studioflow_commercial.claim_subscription_test_order(uuid,uuid) to service_role;
grant execute on function studioflow_commercial.bind_subscription_test_order(uuid,text) to service_role;
grant execute on function studioflow_commercial.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) to service_role;
grant execute on function studioflow_commercial.claim_subscription_test_webhook_event(text,text,text) to service_role;
grant execute on function studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text) to service_role;

revoke all on function public.studioflow_create_subscription_test_order(uuid,text,text,uuid) from public,anon,authenticated;
revoke all on function public.studioflow_claim_subscription_test_order(uuid,uuid) from public,anon,authenticated;
revoke all on function public.studioflow_bind_subscription_test_order(uuid,text) from public,anon,authenticated;
revoke all on function public.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) from public,anon,authenticated;
revoke all on function public.claim_subscription_test_webhook_event(text,text,text) from public,anon,authenticated;
revoke all on function public.finish_subscription_test_webhook_event(text,boolean,text) from public,anon,authenticated;

grant execute on function public.studioflow_create_subscription_test_order(uuid,text,text,uuid) to service_role;
grant execute on function public.studioflow_claim_subscription_test_order(uuid,uuid) to service_role;
grant execute on function public.studioflow_bind_subscription_test_order(uuid,text) to service_role;
grant execute on function public.record_subscription_test_payment_attempt(uuid,uuid,text,text,text,bigint,text,text,text) to service_role;
grant execute on function public.claim_subscription_test_webhook_event(text,text,text) to service_role;
grant execute on function public.finish_subscription_test_webhook_event(text,boolean,text) to service_role;
