begin;

-- A browser callback/reload must be able to ask for the canonical status of
-- its existing order without reading commercial tables or trusting URL fields.
-- The Edge Function authenticates the owner, checks that owner in this lookup,
-- and exposes only the narrow result. Test orders remain in their isolated
-- ledger and never acquire a live workspace term.
create or replace function public.studioflow_subscription_order_status(
  p_provider_order_id text,
  p_owner_id uuid,
  p_is_test boolean
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  result jsonb;
begin
  if p_owner_id is null
     or p_provider_order_id is null
     or p_provider_order_id !~ '^order_[A-Za-z0-9]+$'
  then
    raise exception 'INVALID_SUBSCRIPTION_ORDER_LOOKUP';
  end if;

  if p_is_test then
    select pg_catalog.jsonb_build_object(
      'id', o.id,
      'owner_id', o.owner_id,
      'provider_order_id', o.provider_order_id,
      'provider_payment_id', o.provider_payment_id,
      'plan_key', p.plan_key,
      'billing_period', p.billing_period,
      'amount_paise', o.amount_paise,
      'currency', o.currency,
      'status', o.status,
      'created_at', o.created_at,
      'verified_at', o.verified_at,
      'workspace_term_id', null,
      'payment_attempt_status', a.status
    )
    into result
    from studioflow_commercial.subscription_test_orders o
    join studioflow_commercial.plan_versions p on p.id = o.plan_version_id
    left join lateral (
      select attempt.status
      from studioflow_commercial.subscription_test_payment_attempts attempt
      where attempt.order_id = o.id
        and attempt.owner_id = o.owner_id
      order by attempt.created_at desc, attempt.id desc
      limit 1
    ) a on true
    where o.provider_order_id = p_provider_order_id
      and o.owner_id = p_owner_id;
  else
    select pg_catalog.jsonb_build_object(
      'id', o.id,
      'owner_id', o.owner_id,
      'provider_order_id', o.provider_order_id,
      'provider_payment_id', o.provider_payment_id,
      'plan_key', p.plan_key,
      'billing_period', p.billing_period,
      'amount_paise', o.amount_paise,
      'currency', o.currency,
      'status', o.status,
      'created_at', o.created_at,
      'verified_at', o.verified_at,
      'workspace_term_id', o.workspace_term_id,
      'payment_attempt_status', a.status
    )
    into result
    from studioflow_commercial.subscription_orders o
    join studioflow_commercial.plan_versions p on p.id = o.plan_version_id
    left join lateral (
      select attempt.status
      from studioflow_commercial.subscription_payment_attempts attempt
      where attempt.order_id = o.id
        and attempt.owner_id = o.owner_id
      order by attempt.created_at desc, attempt.id desc
      limit 1
    ) a on true
    where o.provider_order_id = p_provider_order_id
      and o.owner_id = p_owner_id;
  end if;

  return result;
end;
$function$;

revoke all on function public.studioflow_subscription_order_status(text, uuid, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.studioflow_subscription_order_status(text, uuid, boolean)
  to service_role;

-- Mirror the existing live-ledger outstanding-order guard in the isolated
-- Test ledger. A failed/uncertain Test attempt must be reconciled on its saved
-- order rather than opening another provider checkout with a new request key.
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
    ) then raise exception 'REQUEST_KEY_CONFLICT'; end if;
    return pg_catalog.to_jsonb(existing_order);
  end if;

  if exists (
    select 1 from studioflow_commercial.subscription_test_orders
     where owner_id = p_owner and status in ('created','pending')
  ) then
    raise exception 'UNRESOLVED_SUBSCRIPTION_TEST_ORDER';
  end if;

  select * into selected_plan
    from studioflow_commercial.plan_versions
   where plan_key = p_plan and billing_period = p_period
     and price_paise > 0 and entitlements->>'commission_bps' = '0'
   order by version desc limit 1;
  if selected_plan.id is null then raise exception 'PLAN_NOT_AVAILABLE'; end if;

  select id into selected_policy
    from studioflow_commercial.policy_versions
   where policy_key = 'nexora_subscription'
     and rules->>'commission_bps' = '0'
   order by version desc limit 1;
  if selected_policy is null then raise exception 'SUBSCRIPTION_POLICY_MISSING'; end if;

  select pg_catalog.to_jsonb(b) - 'owner_id' into billing_details
    from studioflow_commercial.billing_profiles b where b.owner_id = p_owner;
  if billing_details is null then billing_details := '{}'::jsonb; end if;

  insert into studioflow_commercial.subscription_test_orders(
    owner_id,plan_version_id,policy_version_id,request_key,
    amount_paise,currency,billing_snapshot,status
  ) values (
    p_owner,selected_plan.id,selected_policy,p_request_key,
    selected_plan.price_paise,'INR',billing_details,'created'
  ) returning pg_catalog.to_jsonb(subscription_test_orders.*) into result;
  return result;
end;
$function$;

-- Attach the immutable commercial terms to the order before any Razorpay
-- create call. The Edge Function supplies only a server-derived tax calculation;
-- this RPC independently binds every plan/price/cycle field to the ledger row.
create or replace function public.studioflow_snapshot_subscription_order(
  p_order_id uuid,
  p_owner_id uuid,
  p_is_test boolean,
  p_tax_snapshot jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  selected_plan_version uuid;
  selected_plan_key text;
  selected_billing_period text;
  selected_amount bigint;
  selected_currency text;
  selected_billing_snapshot jsonb;
  commercial_snapshot jsonb;
  tax_status text;
begin
  if p_order_id is null or p_owner_id is null or p_is_test is null or
     pg_catalog.jsonb_typeof(p_tax_snapshot) <> 'object' or
     p_tax_snapshot->>'prices_include_tax' is distinct from 'true'
  then
    raise exception 'INVALID_SUBSCRIPTION_ORDER_SNAPSHOT';
  end if;

  tax_status := p_tax_snapshot->>'status';
  if p_is_test then
    if tax_status is distinct from 'test_only' then
      raise exception 'INVALID_TEST_TAX_SNAPSHOT';
    end if;
    select o.plan_version_id, p.plan_key, p.billing_period,
           o.amount_paise, o.currency, o.billing_snapshot
      into selected_plan_version, selected_plan_key, selected_billing_period,
           selected_amount, selected_currency, selected_billing_snapshot
      from studioflow_commercial.subscription_test_orders o
      join studioflow_commercial.plan_versions p on p.id = o.plan_version_id
     where o.id = p_order_id and o.owner_id = p_owner_id
     for update of o;
  else
    if tax_status is null or tax_status not in ('pending_review','verified') then
      raise exception 'INVALID_LIVE_TAX_SNAPSHOT';
    end if;
    select o.plan_version_id, p.plan_key, p.billing_period,
           o.amount_paise, o.currency, o.billing_snapshot
      into selected_plan_version, selected_plan_key, selected_billing_period,
           selected_amount, selected_currency, selected_billing_snapshot
      from studioflow_commercial.subscription_orders o
      join studioflow_commercial.plan_versions p on p.id = o.plan_version_id
     where o.id = p_order_id and o.owner_id = p_owner_id
     for update of o;
  end if;

  if not found then raise exception 'SUBSCRIPTION_ORDER_NOT_FOUND'; end if;
  if selected_currency <> 'INR' or selected_amount <= 0 or
     coalesce(p_tax_snapshot->>'gross_paise', '') <> selected_amount::text
  then
    raise exception 'SUBSCRIPTION_ORDER_SNAPSHOT_AMOUNT_MISMATCH';
  end if;

  if tax_status = 'verified' then
    if not (p_tax_snapshot ? 'rate_bps') or
       coalesce((p_tax_snapshot->>'rate_bps')::integer, 0) not between 1 and 10000 or
       coalesce(p_tax_snapshot->>'supply_kind', '') not in ('intra_state','inter_state') or
       coalesce(p_tax_snapshot->>'supplier_gstin', '') !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' or
       pg_catalog.length(pg_catalog.btrim(coalesce(p_tax_snapshot->>'supplier_legal_name', ''))) < 2 or
       coalesce(p_tax_snapshot->>'supplier_state_code', '') !~ '^[0-9]{2}$' or
       coalesce(p_tax_snapshot->>'recipient_state_code', '') !~ '^[0-9]{2}$' or
       coalesce(p_tax_snapshot->>'sac_code', '') !~ '^[0-9]{6}$' or
       ((p_tax_snapshot->>'supplier_state_code' = p_tax_snapshot->>'recipient_state_code')
         is distinct from (p_tax_snapshot->>'supply_kind' = 'intra_state')) or
       coalesce((p_tax_snapshot->>'taxable_paise')::bigint, -1) < 0 or
       coalesce((p_tax_snapshot->>'cgst_paise')::bigint, -1) < 0 or
       coalesce((p_tax_snapshot->>'sgst_paise')::bigint, -1) < 0 or
       coalesce((p_tax_snapshot->>'igst_paise')::bigint, -1) < 0 or
       coalesce((p_tax_snapshot->>'taxable_paise')::bigint, -1) +
       coalesce((p_tax_snapshot->>'cgst_paise')::bigint, -1) +
       coalesce((p_tax_snapshot->>'sgst_paise')::bigint, -1) +
       coalesce((p_tax_snapshot->>'igst_paise')::bigint, -1) <> selected_amount or
       coalesce((p_tax_snapshot->>'taxable_paise')::bigint, -1) <>
         pg_catalog.round(selected_amount::numeric * 10000 /
           (10000 + (p_tax_snapshot->>'rate_bps')::integer))::bigint or
       (p_tax_snapshot->>'supply_kind' = 'intra_state' and
         (coalesce((p_tax_snapshot->>'igst_paise')::bigint, -1) <> 0 or
          coalesce((p_tax_snapshot->>'cgst_paise')::bigint, -1) <>
            pg_catalog.floor((selected_amount -
              (p_tax_snapshot->>'taxable_paise')::bigint)::numeric / 2)::bigint or
          coalesce((p_tax_snapshot->>'sgst_paise')::bigint, -1) <>
            selected_amount - (p_tax_snapshot->>'taxable_paise')::bigint -
            pg_catalog.floor((selected_amount -
              (p_tax_snapshot->>'taxable_paise')::bigint)::numeric / 2)::bigint)) or
       (p_tax_snapshot->>'supply_kind' = 'inter_state' and
         (coalesce((p_tax_snapshot->>'cgst_paise')::bigint, -1) <> 0 or
          coalesce((p_tax_snapshot->>'sgst_paise')::bigint, -1) <> 0 or
          coalesce((p_tax_snapshot->>'igst_paise')::bigint, -1) <>
            selected_amount - (p_tax_snapshot->>'taxable_paise')::bigint))
    then
      raise exception 'INVALID_VERIFIED_TAX_SNAPSHOT';
    end if;
  elsif tax_status = 'pending_review' then
    if coalesce(p_tax_snapshot->'rate_bps', 'null'::jsonb) <> 'null'::jsonb or
       coalesce(p_tax_snapshot->'taxable_paise', 'null'::jsonb) <> 'null'::jsonb or
       coalesce(p_tax_snapshot->'cgst_paise', 'null'::jsonb) <> 'null'::jsonb or
       coalesce(p_tax_snapshot->'sgst_paise', 'null'::jsonb) <> 'null'::jsonb or
       coalesce(p_tax_snapshot->'igst_paise', 'null'::jsonb) <> 'null'::jsonb
    then
      raise exception 'UNVERIFIED_TAX_SNAPSHOT_HAS_TAX_BREAKDOWN';
    end if;
  elsif tax_status = 'test_only' then
    if coalesce(p_tax_snapshot->'rate_bps', 'null'::jsonb) <> 'null'::jsonb or
       coalesce(p_tax_snapshot->'taxable_paise', 'null'::jsonb) <> 'null'::jsonb or
       coalesce(p_tax_snapshot->'cgst_paise', 'null'::jsonb) <> 'null'::jsonb or
       coalesce(p_tax_snapshot->'sgst_paise', 'null'::jsonb) <> 'null'::jsonb or
       coalesce(p_tax_snapshot->'igst_paise', 'null'::jsonb) <> 'null'::jsonb
    then
      raise exception 'TEST_TAX_SNAPSHOT_MUST_NOT_ASSERT_TAX';
    end if;
  end if;

  commercial_snapshot := pg_catalog.jsonb_build_object(
    'snapshot_version', 1,
    'workspace_owner_id', p_owner_id,
    'workspace_id', p_owner_id,
    'plan_key', selected_plan_key,
    'plan_version_id', selected_plan_version,
    'billing_period', selected_billing_period,
    'price_paise', selected_amount,
    'amount_paise', selected_amount,
    'currency', selected_currency,
    'tax', p_tax_snapshot
  );

  if p_is_test then
    if selected_billing_snapshot ? 'commercial' then
      commercial_snapshot := selected_billing_snapshot->'commercial';
    else
      update studioflow_commercial.subscription_test_orders
         set billing_snapshot = selected_billing_snapshot ||
           pg_catalog.jsonb_build_object('commercial', commercial_snapshot)
       where id = p_order_id and owner_id = p_owner_id;
    end if;
  else
    if selected_billing_snapshot ? 'commercial' then
      commercial_snapshot := selected_billing_snapshot->'commercial';
    else
      update studioflow_commercial.subscription_orders
         set billing_snapshot = selected_billing_snapshot ||
           pg_catalog.jsonb_build_object('commercial', commercial_snapshot)
       where id = p_order_id and owner_id = p_owner_id;
    end if;
  end if;
  return commercial_snapshot;
end;
$function$;

revoke all on function public.studioflow_snapshot_subscription_order(uuid,uuid,boolean,jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.studioflow_snapshot_subscription_order(uuid,uuid,boolean,jsonb)
  to service_role;

commit;
