-- Reconcile the commercial objects that were previously applied manually.
-- This migration is idempotent: existing primary keys, plan IDs and term history are preserved.
-- The function source and seed snapshots were inspected from production before this backfill.
begin;

create table if not exists studioflow_commercial.billing_profiles (
  owner_id uuid primary key references public.studioflow_accounts(user_id),
  legal_name text not null,
  gstin text,
  billing_address text not null,
  state_code text not null,
  postal_code text not null,
  updated_at timestamptz not null default now(),
  constraint billing_profiles_legal_name_check check (length(btrim(legal_name)) between 2 and 200),
  constraint billing_profiles_billing_address_check check (length(btrim(billing_address)) between 5 and 1000),
  constraint billing_profiles_state_code_check check (state_code = any(array['01','02','03','04','05','06','07','08','09','10','11','12','13','14','15','16','17','18','19','20','21','22','23','24','26','27','29','30','31','32','33','34','35','36','37','38']::text[])),
  constraint billing_profiles_postal_code_check check (postal_code ~ '^[1-9][0-9]{5}$'),
  constraint billing_profiles_gstin_check check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  constraint billing_profiles_check check (gstin is null or substring(gstin from 1 for 2) = state_code)
);

create table if not exists studioflow_commercial.subscription_orders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.studioflow_accounts(user_id),
  plan_version_id uuid not null references studioflow_commercial.plan_versions(id),
  policy_version_id uuid not null references studioflow_commercial.policy_versions(id),
  request_key uuid not null,
  amount_paise bigint not null check (amount_paise > 0),
  currency text not null default 'INR' check (currency = 'INR'),
  provider text not null default 'razorpay' check (provider = 'razorpay'),
  provider_order_id text unique,
  provider_payment_id text unique,
  status text not null default 'created' check (status in ('created','pending','captured','failed','expired','refund_required')),
  billing_snapshot jsonb not null check (jsonb_typeof(billing_snapshot) = 'object'),
  workspace_term_id uuid,
  created_at timestamptz not null default now(),
  verified_at timestamptz,
  provider_creation_claimed_at timestamptz,
  constraint subscription_orders_owner_id_request_key_key unique (owner_id,request_key),
  constraint subscription_orders_workspace_term_id_owner_id_fkey foreign key (workspace_term_id,owner_id) references studioflow_commercial.workspace_terms(id,owner_id),
  constraint subscription_orders_check check (status <> 'captured' or (provider_order_id is not null and provider_payment_id is not null and verified_at is not null and workspace_term_id is not null))
);

create index if not exists subscription_orders_owner_idx
  on studioflow_commercial.subscription_orders(owner_id,created_at desc);

alter table studioflow_commercial.billing_profiles enable row level security;
alter table studioflow_commercial.subscription_orders enable row level security;
revoke all on studioflow_commercial.billing_profiles, studioflow_commercial.subscription_orders from public, anon, authenticated, service_role;
grant select, insert on studioflow_commercial.billing_profiles, studioflow_commercial.subscription_orders to service_role;
drop policy if exists billing_profiles_service_only on studioflow_commercial.billing_profiles;
create policy billing_profiles_service_only on studioflow_commercial.billing_profiles for all to service_role using (true) with check (true);
drop policy if exists subscription_orders_service_only on studioflow_commercial.subscription_orders;
create policy subscription_orders_service_only on studioflow_commercial.subscription_orders for all to service_role using (true) with check (true);

-- Replay the existing plan/policy records into clean staging without changing live IDs.
insert into studioflow_commercial.plan_versions
(id,plan_key,version,billing_period,catalogue_plan_id,currency,price_paise,entitlements,created_at)
values
('465b39c2-263c-4bbf-8460-b92f7e64664d'::uuid,'grow',1,'annual',null,'INR',1499000,'{"limits":{"ai_credits":{"configured":false},"active_staff":{"maximum":3},"whatsapp_credits":{"configured":false}},"features":{"qr":true,"crm":true,"pos":true,"notes":true,"stock":true,"alerts":true,"recall":false,"repeat":true,"social":true,"gallery":true,"loyalty":false,"revenue":true,"sharing":true,"branches":false,"expenses":true,"insights":true,"invoices":true,"location":true,"payments":true,"profiles":true,"services":true,"whatsapp":true,"analytics":true,"campaigns":false,"catalogue":true,"follow-up":true,"inventory":true,"marketing":true,"reminders":true,"retention":false,"attendance":false,"scheduling":true,"daily-sales":true,"performance":false,"permissions":true,"availability":true,"mini-website":true,"segmentation":true,"staff-access":true,"transactions":true,"whatsapp-api":false,"notifications":true,"product-sales":true,"staff-reports":false,"stock-reports":false,"multiple-staff":true,"online-booking":true,"staff-profiles":true,"booking-history":true,"booking-reports":true,"premium-support":false,"service-billing":true,"service-pricing":true,"business-profile":true,"customer-reports":true,"priority-support":false,"staff-management":true,"customer-database":true,"inventory-reports":false,"revenue-analytics":true,"advanced-analytics":false,"booking-management":true,"advanced-permissions":false,"performance-dashboard":true,"advanced-salon-management":false},"commission_bps":0}'::jsonb,'2026-12-02 06:10:11.868422+00'::timestamptz),
('53101835-b69d-4140-a4be-bfe55534b5e2'::uuid,'grow',1,'days_30',null,'INR',166556,'{"limits":{"ai_credits":{"configured":false},"active_staff":{"maximum":3},"whatsapp_credits":{"configured":false}},"features":{"qr":true,"crm":true,"pos":true,"notes":true,"stock":true,"alerts":true,"recall":false,"repeat":true,"social":true,"gallery":true,"loyalty":false,"revenue":true,"sharing":true,"branches":false,"expenses":true,"insights":true,"invoices":true,"location":true,"payments":true,"profiles":true,"services":true,"whatsapp":true,"analytics":true,"campaigns":false,"catalogue":true,"follow-up":true,"inventory":true,"marketing":true,"reminders":true,"retention":false,"attendance":false,"scheduling":true,"daily-sales":true,"performance":false,"permissions":true,"availability":true,"mini-website":true,"segmentation":true,"staff-access":true,"transactions":true,"whatsapp-api":false,"notifications":true,"product-sales":true,"staff-reports":false,"stock-reports":false,"multiple-staff":true,"online-booking":true,"staff-profiles":true,"booking-history":true,"booking-reports":true,"premium-support":false,"service-billing":true,"service-pricing":true,"business-profile":true,"customer-reports":true,"priority-support":false,"staff-management":true,"customer-database":true,"inventory-reports":false,"revenue-analytics":true,"advanced-analytics":false,"booking-management":true,"advanced-permissions":false,"performance-dashboard":true,"advanced-salon-management":false},"commission_bps":0}'::jsonb,'2026-12-02 06:10:11.868422+00'::timestamptz),
('64de80a3-c559-4eea-8ecb-32f1223325dd'::uuid,'grow',1,'trial',null,'INR',0,'{"limits":{"ai_credits":{"configured":false},"active_staff":{"maximum":3},"whatsapp_credits":{"configured":false}},"features":{"qr":true,"crm":true,"pos":true,"notes":true,"stock":true,"alerts":true,"recall":false,"repeat":true,"social":true,"gallery":true,"loyalty":false,"revenue":true,"sharing":true,"branches":false,"expenses":true,"insights":true,"invoices":true,"location":true,"payments":true,"profiles":true,"services":true,"whatsapp":true,"analytics":true,"campaigns":false,"catalogue":true,"follow-up":true,"inventory":true,"marketing":true,"reminders":true,"retention":false,"attendance":false,"scheduling":true,"daily-sales":true,"performance":false,"permissions":true,"availability":true,"mini-website":true,"segmentation":true,"staff-access":true,"transactions":true,"whatsapp-api":false,"notifications":true,"product-sales":true,"staff-reports":false,"stock-reports":false,"multiple-staff":true,"online-booking":true,"staff-profiles":true,"booking-history":true,"booking-reports":true,"premium-support":false,"service-billing":true,"service-pricing":true,"business-profile":true,"customer-reports":true,"priority-support":false,"staff-management":true,"customer-database":true,"inventory-reports":false,"revenue-analytics":true,"advanced-analytics":false,"booking-management":true,"advanced-permissions":false,"performance-dashboard":true,"advanced-salon-management":false},"commission_bps":0}'::jsonb,'2026-12-02 06:11:35.717789+00'::timestamptz),
('31dc07f7-0c33-4002-862d-38871f66fd7d'::uuid,'lite',1,'annual',null,'INR',799000,'{"limits":{"ai_credits":{"configured":false},"active_staff":{"maximum":0},"whatsapp_credits":{"configured":false}},"features":{"qr":true,"crm":false,"pos":true,"notes":true,"stock":false,"alerts":false,"recall":false,"repeat":false,"social":true,"gallery":true,"loyalty":false,"revenue":false,"sharing":true,"branches":false,"expenses":false,"insights":false,"invoices":true,"location":true,"payments":true,"profiles":true,"services":true,"whatsapp":false,"analytics":true,"campaigns":false,"catalogue":false,"follow-up":false,"inventory":false,"marketing":false,"reminders":false,"retention":false,"attendance":false,"scheduling":false,"daily-sales":true,"performance":false,"permissions":false,"availability":true,"mini-website":true,"segmentation":false,"staff-access":false,"transactions":true,"whatsapp-api":false,"notifications":false,"product-sales":false,"staff-reports":false,"stock-reports":false,"multiple-staff":false,"online-booking":true,"staff-profiles":false,"booking-history":true,"booking-reports":true,"premium-support":false,"service-billing":true,"service-pricing":true,"business-profile":true,"customer-reports":false,"priority-support":false,"staff-management":false,"customer-database":true,"inventory-reports":false,"revenue-analytics":false,"advanced-analytics":false,"booking-management":true,"advanced-permissions":false,"performance-dashboard":false,"advanced-salon-management":false},"commission_bps":0}'::jsonb,'2026-12-02 06:10:11.868422+00'::timestamptz),
('315872cb-0553-46e6-9982-d4fb53b3b05c'::uuid,'lite',1,'days_30',null,'INR',83229,'{"limits":{"ai_credits":{"configured":false},"active_staff":{"maximum":0},"whatsapp_credits":{"configured":false}},"features":{"qr":true,"crm":false,"pos":true,"notes":true,"stock":false,"alerts":false,"recall":false,"repeat":false,"social":true,"gallery":true,"loyalty":false,"revenue":false,"sharing":true,"branches":false,"expenses":false,"insights":false,"invoices":true,"location":true,"payments":true,"profiles":true,"services":true,"whatsapp":false,"analytics":true,"campaigns":false,"catalogue":false,"follow-up":false,"inventory":false,"marketing":false,"reminders":false,"retention":false,"attendance":false,"scheduling":false,"daily-sales":true,"performance":false,"permissions":false,"availability":true,"mini-website":true,"segmentation":false,"staff-access":false,"transactions":true,"whatsapp-api":false,"notifications":false,"product-sales":false,"staff-reports":false,"stock-reports":false,"multiple-staff":false,"online-booking":true,"staff-profiles":false,"booking-history":true,"booking-reports":true,"premium-support":false,"service-billing":true,"service-pricing":true,"business-profile":true,"customer-reports":false,"priority-support":false,"staff-management":false,"customer-database":true,"inventory-reports":false,"revenue-analytics":false,"advanced-analytics":false,"booking-management":true,"advanced-permissions":false,"performance-dashboard":false,"advanced-salon-management":false},"commission_bps":0}'::jsonb,'2026-12-02 06:10:11.868422+00'::timestamptz),
('350b8a98-f791-494a-accb-3544cf192aa5'::uuid,'premium',1,'annual',null,'INR',4999000,'{"limits":{"ai_credits":{"configured":false},"active_staff":{"maximum":25},"whatsapp_credits":{"configured":false}},"features":{"qr":true,"crm":true,"pos":true,"notes":true,"stock":true,"alerts":true,"recall":true,"repeat":true,"social":true,"gallery":true,"loyalty":true,"revenue":true,"sharing":true,"branches":true,"expenses":true,"insights":true,"invoices":true,"location":true,"payments":true,"profiles":true,"services":true,"whatsapp":true,"analytics":true,"campaigns":true,"catalogue":true,"follow-up":true,"inventory":true,"marketing":true,"reminders":true,"retention":true,"attendance":true,"scheduling":true,"daily-sales":true,"performance":true,"permissions":true,"availability":true,"mini-website":true,"segmentation":true,"staff-access":true,"transactions":true,"whatsapp-api":true,"notifications":true,"product-sales":true,"staff-reports":true,"stock-reports":true,"multiple-staff":true,"online-booking":true,"staff-profiles":true,"booking-history":true,"booking-reports":true,"premium-support":false,"service-billing":true,"service-pricing":true,"business-profile":true,"customer-reports":true,"priority-support":false,"staff-management":true,"customer-database":true,"inventory-reports":true,"revenue-analytics":true,"advanced-analytics":true,"booking-management":true,"advanced-permissions":true,"performance-dashboard":true,"advanced-salon-management":true},"commission_bps":0}'::jsonb,'2026-12-02 06:10:11.868422+00'::timestamptz),
('b0b5d545-87c3-4767-9e81-79fc1a80a1f8'::uuid,'premium',1,'days_30',null,'INR',694306,'{"limits":{"ai_credits":{"configured":false},"active_staff":{"maximum":25},"whatsapp_credits":{"configured":false}},"features":{"qr":true,"crm":true,"pos":true,"notes":true,"stock":true,"alerts":true,"recall":true,"repeat":true,"social":true,"gallery":true,"loyalty":true,"revenue":true,"sharing":true,"branches":true,"expenses":true,"insights":true,"invoices":true,"location":true,"payments":true,"profiles":true,"services":true,"whatsapp":true,"analytics":true,"campaigns":true,"catalogue":true,"follow-up":true,"inventory":true,"marketing":true,"reminders":true,"retention":true,"attendance":true,"scheduling":true,"daily-sales":true,"performance":true,"permissions":true,"availability":true,"mini-website":true,"segmentation":true,"staff-access":true,"transactions":true,"whatsapp-api":true,"notifications":true,"product-sales":true,"staff-reports":true,"stock-reports":true,"multiple-staff":true,"online-booking":true,"staff-profiles":true,"booking-history":true,"booking-reports":true,"premium-support":false,"service-billing":true,"service-pricing":true,"business-profile":true,"customer-reports":true,"priority-support":false,"staff-management":true,"customer-database":true,"inventory-reports":true,"revenue-analytics":true,"advanced-analytics":true,"booking-management":true,"advanced-permissions":true,"performance-dashboard":true,"advanced-salon-management":true},"commission_bps":0}'::jsonb,'2026-12-02 06:10:11.868422+00'::timestamptz),
('69272820-5393-4c36-a11c-5cd4e3d39de1'::uuid,'standard',1,'annual',null,'INR',2499000,'{"limits":{"ai_credits":{"configured":false},"active_staff":{"maximum":8},"whatsapp_credits":{"configured":false}},"features":{"qr":true,"crm":true,"pos":true,"notes":true,"stock":true,"alerts":true,"recall":true,"repeat":true,"social":true,"gallery":true,"loyalty":true,"revenue":true,"sharing":true,"branches":false,"expenses":true,"insights":true,"invoices":true,"location":true,"payments":true,"profiles":true,"services":true,"whatsapp":true,"analytics":true,"campaigns":true,"catalogue":true,"follow-up":true,"inventory":true,"marketing":true,"reminders":true,"retention":true,"attendance":true,"scheduling":true,"daily-sales":true,"performance":true,"permissions":true,"availability":true,"mini-website":true,"segmentation":true,"staff-access":true,"transactions":true,"whatsapp-api":true,"notifications":true,"product-sales":true,"staff-reports":true,"stock-reports":true,"multiple-staff":true,"online-booking":true,"staff-profiles":true,"booking-history":true,"booking-reports":true,"premium-support":false,"service-billing":true,"service-pricing":true,"business-profile":true,"customer-reports":true,"priority-support":false,"staff-management":true,"customer-database":true,"inventory-reports":true,"revenue-analytics":true,"advanced-analytics":true,"booking-management":true,"advanced-permissions":true,"performance-dashboard":true,"advanced-salon-management":true},"commission_bps":0}'::jsonb,'2026-12-02 06:10:11.868422+00'::timestamptz),
('6282b892-abe0-4f41-ba10-f230e62b07fa'::uuid,'standard',1,'days_30',null,'INR',297500,'{"limits":{"ai_credits":{"configured":false},"active_staff":{"maximum":8},"whatsapp_credits":{"configured":false}},"features":{"qr":true,"crm":true,"pos":true,"notes":true,"stock":true,"alerts":true,"recall":true,"repeat":true,"social":true,"gallery":true,"loyalty":true,"revenue":true,"sharing":true,"branches":false,"expenses":true,"insights":true,"invoices":true,"location":true,"payments":true,"profiles":true,"services":true,"whatsapp":true,"analytics":true,"campaigns":true,"catalogue":true,"follow-up":true,"inventory":true,"marketing":true,"reminders":true,"retention":true,"attendance":true,"scheduling":true,"daily-sales":true,"performance":true,"permissions":true,"availability":true,"mini-website":true,"segmentation":true,"staff-access":true,"transactions":true,"whatsapp-api":true,"notifications":true,"product-sales":true,"staff-reports":true,"stock-reports":true,"multiple-staff":true,"online-booking":true,"staff-profiles":true,"booking-history":true,"booking-reports":true,"premium-support":false,"service-billing":true,"service-pricing":true,"business-profile":true,"customer-reports":true,"priority-support":false,"staff-management":true,"customer-database":true,"inventory-reports":true,"revenue-analytics":true,"advanced-analytics":true,"booking-management":true,"advanced-permissions":true,"performance-dashboard":true,"advanced-salon-management":true},"commission_bps":0}'::jsonb,'2026-12-02 06:10:11.868422+00'::timestamptz),
('9e286f69-de22-42e1-8d9b-49a87354e721'::uuid,'standard',1,'trial',null,'INR',0,'{"limits":{"ai_credits":{"configured":false},"active_staff":{"maximum":8},"whatsapp_credits":{"configured":false}},"features":{"qr":true,"crm":true,"pos":true,"notes":true,"stock":true,"alerts":true,"recall":true,"repeat":true,"social":true,"gallery":true,"loyalty":true,"revenue":true,"sharing":true,"branches":false,"expenses":true,"insights":true,"invoices":true,"location":true,"payments":true,"profiles":true,"services":true,"whatsapp":true,"analytics":true,"campaigns":true,"catalogue":true,"follow-up":true,"inventory":true,"marketing":true,"reminders":true,"retention":true,"attendance":true,"scheduling":true,"daily-sales":true,"performance":true,"permissions":true,"availability":true,"mini-website":true,"segmentation":true,"staff-access":true,"transactions":true,"whatsapp-api":true,"notifications":true,"product-sales":true,"staff-reports":true,"stock-reports":true,"multiple-staff":true,"online-booking":true,"staff-profiles":true,"booking-history":true,"booking-reports":true,"premium-support":false,"service-billing":true,"service-pricing":true,"business-profile":true,"customer-reports":true,"priority-support":false,"staff-management":true,"customer-database":true,"inventory-reports":true,"revenue-analytics":true,"advanced-analytics":true,"booking-management":true,"advanced-permissions":true,"performance-dashboard":true,"advanced-salon-management":true},"commission_bps":0}'::jsonb,'2026-12-02 06:11:35.717789+00'::timestamptz)
on conflict (plan_key,version,billing_period) do nothing;

insert into studioflow_commercial.policy_versions
(id,policy_key,version,approval_ref,rules,created_at)
values
('06af03e6-953e-4af3-9738-bcbbdf4c4a90'::uuid,'nexora_subscription',1,'NEXORA-PHASE-02-PRODUCT-APPROVAL','{"sac":"998314","gst_bps":1800,"trial_days":14,"auto_charge":false,"expiry_access":"lite","commission_bps":0,"supplier_state_code":"08"}'::jsonb,'2026-12-02 06:15:23.551633+00'::timestamptz)
on conflict (policy_key,version) do nothing;

-- Verify the manually-created foundations have the expected row counts and constraints.
do $$
declare v_plans integer; v_policies integer;
begin
  select count(*) into v_plans from studioflow_commercial.plan_versions;
  select count(*) into v_policies from studioflow_commercial.policy_versions where policy_key='nexora_subscription';
  if v_plans < 10 or v_policies < 1 then
    raise exception 'COMMERCIAL_SEED_SYNC_FAILED: plan versions %, policy versions %',v_plans,v_policies;
  end if;
  if not (select relrowsecurity from pg_class where oid='studioflow_commercial.billing_profiles'::regclass)
     or not (select relrowsecurity from pg_class where oid='studioflow_commercial.subscription_orders'::regclass) then
    raise exception 'COMMERCIAL_RLS_NOT_ENABLED';
  end if;
  if has_table_privilege('anon','studioflow_commercial.subscription_orders','SELECT')
     or has_table_privilege('authenticated','studioflow_commercial.subscription_orders','SELECT')
     or has_table_privilege('anon','studioflow_commercial.billing_profiles','SELECT')
     or has_table_privilege('authenticated','studioflow_commercial.billing_profiles','SELECT') then
    raise exception 'COMMERCIAL_TABLE_EXPOSED_TO_BROWSER_ROLE';
  end if;
end
$$;

-- Definitions below are the manually applied production RPCs, made version-controlled.
CREATE OR REPLACE FUNCTION studioflow_commercial.create_subscription_order(p_owner uuid, p_plan text, p_period text, p_request_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    selected_plan studioflow_commercial.plan_versions%rowtype;
    selected_policy uuid;
    billing_details jsonb;
    existing_order studioflow_commercial.subscription_orders%rowtype;
    result jsonb;
begin

    if p_owner is null
       or p_request_key is null
       or p_plan is null
       or p_period is null
       or p_plan not in (
           'lite','grow','standard','premium'
       )
       or p_period not in (
           'days_30','annual'
       )
    then
        raise exception 'INVALID_SUBSCRIPTION_REQUEST';
    end if;

    if current_setting('transaction_isolation')
       <> 'read committed'
    then
        raise exception 'UNSUPPORTED_TRANSACTION_ISOLATION';
    end if;

    perform 1
    from public.studioflow_accounts
    where user_id = p_owner
    for update;

    if not found then
        raise exception 'WORKSPACE_NOT_FOUND';
    end if;

    -- Idempotent request handling.

    select *
    into existing_order
    from studioflow_commercial.subscription_orders
    where owner_id = p_owner
      and request_key = p_request_key;

    if found then

        if not exists (
            select 1
            from studioflow_commercial.plan_versions
            where id = existing_order.plan_version_id
              and plan_key = p_plan
              and billing_period = p_period
        ) then
            raise exception 'REQUEST_KEY_CONFLICT';
        end if;

        return to_jsonb(existing_order);

    end if;

    -- Do not mix marketplace and subscription models.

    if exists (
        select 1
        from studioflow_commercial.active_workspace_term(
            p_owner,
            clock_timestamp()
        ) t
        join studioflow_commercial.plan_versions p
            on p.id = t.plan_version_id
        where p.billing_period = 'partner'
    ) then
        raise exception 'MARKETPLACE_PARTNER_ACTIVE';
    end if;

    -- Prevent duplicate outstanding orders.

    if exists (
        select 1
        from studioflow_commercial.subscription_orders
        where owner_id = p_owner
          and status in (
              'created',
              'pending',
              'refund_required'
          )
    ) then
        raise exception 'UNRESOLVED_SUBSCRIPTION_ORDER';
    end if;

    -- Prevent duplicate future subscription terms.

    if exists (
        select 1
        from studioflow_commercial.workspace_terms
        where owner_id = p_owner
          and starts_at > clock_timestamp()
    ) then
        raise exception 'FUTURE_SUBSCRIPTION_EXISTS';
    end if;

    -- Resolve approved price from database only.

    select *
    into selected_plan
    from studioflow_commercial.plan_versions
    where plan_key = p_plan
      and billing_period = p_period
      and price_paise > 0
      and entitlements->>'commission_bps' = '0'
    order by version desc
    limit 1;

    if selected_plan.id is null then
        raise exception 'PLAN_NOT_AVAILABLE';
    end if;

    select id
    into selected_policy
    from studioflow_commercial.policy_versions
    where policy_key = 'nexora_subscription'
      and rules->>'commission_bps' = '0'
    order by version desc
    limit 1;

    if selected_policy is null then
        raise exception 'SUBSCRIPTION_POLICY_MISSING';
    end if;

    -- Snapshot billing details before payment.

    select to_jsonb(b) - 'owner_id'
    into billing_details
    from studioflow_commercial.billing_profiles b
    where b.owner_id = p_owner;

    if billing_details is null then
        raise exception 'BILLING_PROFILE_REQUIRED';
    end if;

    insert into studioflow_commercial.subscription_orders
    (
        owner_id,
        plan_version_id,
        policy_version_id,
        request_key,
        amount_paise,
        currency,
        billing_snapshot,
        status
    )
    values
    (
        p_owner,
        selected_plan.id,
        selected_policy,
        p_request_key,
        selected_plan.price_paise,
        'INR',
        billing_details,
        'created'
    )
    returning to_jsonb(subscription_orders.*)
    into result;

    return result;

end;
$function$;


CREATE OR REPLACE FUNCTION studioflow_commercial.claim_subscription_order(p_order uuid, p_owner uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    selected_order studioflow_commercial.subscription_orders%rowtype;
    was_reclaimed boolean := false;
begin
    select *
    into selected_order
    from studioflow_commercial.subscription_orders
    where id = p_order
      and owner_id = p_owner
    for update;

    if not found then
        raise exception 'ORDER_NOT_FOUND';
    end if;

    if selected_order.provider_order_id is not null then
        return jsonb_build_object(
            'claimed', false,
            'reclaimed', false,
            'order', to_jsonb(selected_order)
        );
    end if;

    if selected_order.status <> 'created' then
        raise exception 'INVALID_ORDER_STATUS';
    end if;

    if selected_order.provider_creation_claimed_at is not null then
        if selected_order.provider_creation_claimed_at
           > clock_timestamp() - interval '2 minutes' then
            return jsonb_build_object(
                'claimed', false,
                'reclaimed', false,
                'order', to_jsonb(selected_order)
            );
        end if;
        was_reclaimed := true;
    end if;

    update studioflow_commercial.subscription_orders
    set provider_creation_claimed_at = clock_timestamp()
    where id = p_order
    returning *
    into selected_order;

    return jsonb_build_object(
        'claimed', true,
        'reclaimed', was_reclaimed,
        'order', to_jsonb(selected_order)
    );
end;
$function$;

CREATE OR REPLACE FUNCTION studioflow_commercial.bind_subscription_order(p_order uuid, p_provider_order text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    result studioflow_commercial.subscription_orders%rowtype;
begin

    if p_provider_order is null
       or p_provider_order !~ '^order_[A-Za-z0-9]+$'
    then
        raise exception 'INVALID_PROVIDER_ORDER';
    end if;

    select *
    into result
    from studioflow_commercial.subscription_orders
    where id = p_order
    for update;

    if not found then
        raise exception 'ORDER_NOT_FOUND';
    end if;

    if result.provider_order_id = p_provider_order then
        return to_jsonb(result);
    end if;

    if result.provider_order_id is not null
       or result.status <> 'created'
    then
        raise exception 'ORDER_STATE_CONFLICT';
    end if;

    update studioflow_commercial.subscription_orders
    set provider_order_id = p_provider_order,
        status = 'pending'
    where id = p_order
    returning *
    into result;

    return to_jsonb(result);

end;
$function$;


CREATE OR REPLACE FUNCTION studioflow_commercial.activate_paid_subscription(p_provider_order text, p_provider_payment text, p_amount_paise bigint, p_currency text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare

    selected_order studioflow_commercial.subscription_orders%rowtype;

    selected_plan studioflow_commercial.plan_versions%rowtype;

    current_plan studioflow_commercial.plan_versions%rowtype;

    current_term studioflow_commercial.workspace_terms%rowtype;

    selected_owner uuid;

    new_term uuid;

    verified_time timestamptz;

    start_time timestamptz;

    end_time timestamptz;

begin

    if current_setting('transaction_isolation')
       <> 'read committed'
    then
        raise exception 'UNSUPPORTED_TRANSACTION_ISOLATION';
    end if;

    if p_provider_order is null
       or p_provider_payment is null
       or p_provider_order !~ '^order_[A-Za-z0-9]+$'
       or p_provider_payment !~ '^pay_[A-Za-z0-9]+$'
       or p_amount_paise is null
       or p_amount_paise <= 0
       or p_currency is distinct from 'INR'
    then
        raise exception 'INVALID_PAYMENT_DATA';
    end if;

    select owner_id
    into selected_owner
    from studioflow_commercial.subscription_orders
    where provider_order_id = p_provider_order;

    if not found then
        raise exception 'SUBSCRIPTION_ORDER_NOT_FOUND';
    end if;

    -- Serialize financial activation per workspace.

    perform 1
    from public.studioflow_accounts
    where user_id = selected_owner
    for update;

    if not found then
        raise exception 'WORKSPACE_NOT_FOUND';
    end if;

    select *
    into selected_order
    from studioflow_commercial.subscription_orders
    where provider_order_id = p_provider_order
      and owner_id = selected_owner
    for update;

    if not found then
        raise exception 'SUBSCRIPTION_ORDER_NOT_FOUND';
    end if;

    if selected_order.amount_paise
       is distinct from p_amount_paise

       or selected_order.currency
       is distinct from p_currency

    then
        raise exception 'PAYMENT_AMOUNT_MISMATCH';
    end if;

    -- Duplicate webhook protection.

    if selected_order.status = 'captured' then

        if selected_order.provider_payment_id
           is distinct from p_provider_payment
        then
            raise exception 'PAYMENT_REFERENCE_CONFLICT';
        end if;

        return jsonb_build_object(
            'success', true,
            'duplicate', true,
            'term_id',
            selected_order.workspace_term_id
        );

    end if;

    if selected_order.status <> 'pending' then
        raise exception 'INVALID_ORDER_STATUS';
    end if;

    if exists (
        select 1
        from studioflow_commercial.subscription_payment_events
        where provider = 'razorpay'
          and provider_reference = p_provider_payment
          and entry_kind = 'capture'
    ) then
        raise exception 'PAYMENT_ALREADY_USED';
    end if;

    select *
    into selected_plan
    from studioflow_commercial.plan_versions
    where id = selected_order.plan_version_id;

    if not found
       or selected_plan.billing_period
          not in ('days_30','annual')
       or selected_plan.price_paise
          is distinct from selected_order.amount_paise
       or selected_plan.entitlements->>'commission_bps'
          is distinct from '0'
    then
        raise exception 'INVALID_PLAN_CONFIGURATION';
    end if;

    verified_time := clock_timestamp();

    start_time := verified_time;

    select *
    into current_term
    from studioflow_commercial.active_workspace_term(
        selected_owner,
        verified_time
    );

    if current_term.id is not null then

        select *
        into current_plan
        from studioflow_commercial.plan_versions
        where id = current_term.plan_version_id;

        -- Paid periods are preserved.

        if current_plan.billing_period in (
            'days_30','annual'
        )
        and current_term.ends_at is not null
        then
            start_time := greatest(
                verified_time,
                current_term.ends_at
            );

        elsif current_plan.billing_period
              is distinct from 'trial'
        then

            update studioflow_commercial.subscription_orders
            set status = 'refund_required',
                provider_payment_id = p_provider_payment,
                verified_at = verified_time
            where id = selected_order.id;

            return jsonb_build_object(
                'success', false,
                'status', 'refund_required',
                'reason', 'INCOMPATIBLE_ACTIVE_TERM'
            );

        end if;

    end if;

    -- Prevent overlapping future purchases.

    if exists (
        select 1
        from studioflow_commercial.workspace_terms
        where owner_id = selected_owner
          and starts_at > verified_time
    ) then

        update studioflow_commercial.subscription_orders
        set status = 'refund_required',
            provider_payment_id = p_provider_payment,
            verified_at = verified_time
        where id = selected_order.id;

        return jsonb_build_object(
            'success', false,
            'status', 'refund_required',
            'reason', 'FUTURE_SUBSCRIPTION_EXISTS'
        );

    end if;

    if selected_plan.billing_period = 'annual' then

        end_time := (
            (start_time at time zone 'Asia/Kolkata')
            + interval '1 year'
        ) at time zone 'Asia/Kolkata';

    else

        end_time := start_time + interval '30 days';

    end if;


    -- Create immutable subscription term.

    insert into studioflow_commercial.workspace_terms
    (
        owner_id,
        plan_version_id,
        policy_version_id,
        starts_at,
        ends_at,
        request_key
    )
    values
    (
        selected_owner,
        selected_order.plan_version_id,
        selected_order.policy_version_id,
        start_time,
        end_time,
        'subscription:' || p_provider_order
    )
    returning id
    into new_term;


    -- Record verified capture.

    insert into
    studioflow_commercial.subscription_payment_events
    (
        owner_id,
        workspace_term_id,
        provider,
        provider_reference,
        entry_kind,
        amount_paise,
        currency,
        verified_at
    )
    values
    (
        selected_owner,
        new_term,
        'razorpay',
        p_provider_payment,
        'capture',
        p_amount_paise,
        'INR',
        verified_time
    );


    -- Update checkout state.

    update studioflow_commercial.subscription_orders
    set status = 'captured',
        provider_payment_id = p_provider_payment,
        workspace_term_id = new_term,
        verified_at = verified_time
    where id = selected_order.id;


    -- Append audit event.

    insert into studioflow_commercial.audit_events
    (
        owner_id,
        actor_id,
        event_type,
        subject_id,
        request_key
    )
    values
    (
        selected_owner,
        null,
        'subscription.payment_captured',
        new_term,
        'capture:' || p_provider_payment
    );


    return jsonb_build_object(
        'success', true,
        'duplicate', false,
        'status',
            case
                when start_time > verified_time
                then 'scheduled'
                else 'active'
            end,
        'term_id', new_term,
        'plan', selected_plan.plan_key,
        'starts_at', start_time,
        'ends_at', end_time,
        'amount_paise', p_amount_paise,
        'commission_bps', 0
    );

end;
$function$;


CREATE OR REPLACE FUNCTION studioflow_commercial.effective_entitlements(p_owner uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    result jsonb;
begin

    select p.entitlements
    into result
    from studioflow_commercial.active_workspace_term(
        p_owner,
        now()
    ) t
    join studioflow_commercial.plan_versions p
        on p.id = t.plan_version_id;

    if result is not null then
        return result;
    end if;

    if not exists (
        select 1
        from studioflow_commercial.workspace_terms
        where owner_id = p_owner
    ) then
        return null;
    end if;

    select entitlements
    into result
    from studioflow_commercial.plan_versions
    where plan_key = 'lite'
    and billing_period = 'annual'
    order by version desc
    limit 1;

    if result is null then
        raise exception 'BILLING_UNAVAILABLE';
    end if;

    return result;
end;
$function$;


CREATE OR REPLACE FUNCTION studioflow_commercial.trial_eligible(p_owner uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    select exists (
        select 1
        from public.studioflow_accounts a
        join auth.users u
            on u.id = a.user_id
        where a.user_id = p_owner

        and (
            u.email_confirmed_at is not null
            or u.phone_confirmed_at is not null
        )

        and coalesce(
            btrim(a.draft->'profile'->>'businessName'),
            ''
        ) <> ''

        and coalesce(
            btrim(a.draft->'profile'->>'address'),
            ''
        ) <> ''

        and coalesce(
            a.draft->'profile'->>'postalCode',
            ''
        ) ~ '^[1-9][0-9]{5}$'

        and not exists (
            select 1
            from studioflow_commercial.workspace_terms t
            join studioflow_commercial.plan_versions p
                on p.id = t.plan_version_id
            where t.owner_id = p_owner
            and p.billing_period = 'trial'
        )

        and not exists (
            select 1
            from studioflow_commercial.active_workspace_term(
                p_owner,
                now()
            )
        )
    );
$function$;


CREATE OR REPLACE FUNCTION studioflow_private.activate_trial(p_plan text DEFAULT 'standard'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare

    actor uuid := auth.uid();
    selected_plan uuid;
    selected_policy uuid;
    new_term uuid;
    started timestamptz;

begin

    if actor is null then
        raise exception 'SIGN_IN_REQUIRED'
            using errcode = '42501';
    end if;

    if not public.studioflow_is_salon_owner(actor) then
        raise exception 'WORKSPACE_ACCESS_DENIED'
            using errcode = '42501';
    end if;

    if p_plan is null
        or p_plan not in ('grow', 'standard')
    then
        raise exception 'INVALID_TRIAL_PLAN';
    end if;

    -- Lock workspace to prevent simultaneous activation.

    perform 1
    from public.studioflow_accounts
    where user_id = actor
    for update;

    if not found then
        raise exception 'WORKSPACE_NOT_FOUND';
    end if;

    if not studioflow_commercial.trial_eligible(actor) then
        raise exception 'TRIAL_NOT_ELIGIBLE';
    end if;

    select id
    into selected_plan
    from studioflow_commercial.plan_versions
    where plan_key = p_plan
        and billing_period = 'trial'
        and price_paise = 0
    order by version desc
    limit 1;

    select id
    into selected_policy
    from studioflow_commercial.policy_versions
    where policy_key = 'nexora_subscription'
    order by version desc
    limit 1;

    if selected_plan is null
        or selected_policy is null
    then
        raise exception 'BILLING_UNAVAILABLE';
    end if;

    started := clock_timestamp();

    insert into studioflow_commercial.workspace_terms
    (
        owner_id,
        plan_version_id,
        policy_version_id,
        starts_at,
        ends_at,
        request_key
    )
    values
    (
        actor,
        selected_plan,
        selected_policy,
        started,
        started + interval '14 days',
        'one-time-trial'
    )
    returning id into new_term;

    insert into studioflow_commercial.audit_events
    (
        owner_id,
        actor_id,
        event_type,
        subject_id,
        request_key
    )
    values
    (
        actor,
        actor,
        'trial.activated',
        new_term,
        'trial-activated'
    );

    return jsonb_build_object(
        'success', true,
        'term_id', new_term,
        'plan', p_plan,
        'starts_at', started,
        'ends_at', started + interval '14 days',
        'trial_days', 14,
        'auto_charge', false,
        'commission_bps', 0
    );

end;
$function$;


CREATE OR REPLACE FUNCTION studioflow_private.owner_billing()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare

    actor uuid := auth.uid();

    current_term jsonb;
    subscription_history jsonb;
    payment_history jsonb;
    billing_details jsonb;
    effective jsonb;

    active_staff integer;
    subscription_status text;

begin

    -- Only authenticated workspace owners.

    if actor is null
        or not public.studioflow_is_salon_owner(actor)
    then

        raise exception 'WORKSPACE_ACCESS_DENIED'
            using errcode = '42501';

    end if;


    -- Read current subscription.

    select jsonb_build_object(

        'id', t.id,

        'plan_key', p.plan_key,

        'version', p.version,

        'billing_period', p.billing_period,

        'price_paise', p.price_paise,

        'currency', p.currency,

        'starts_at', t.starts_at,

        'ends_at', t.ends_at,

        'remaining_days',

        case
            when t.ends_at is null
            then null

            else greatest(
                0,
                ceil(
                    extract(
                        epoch from (t.ends_at - now())
                    ) / 86400
                )
            )
        end

    )

    into current_term

    from studioflow_commercial.active_workspace_term(
        actor,
        now()
    ) t

    join studioflow_commercial.plan_versions p
        on p.id = t.plan_version_id;


    -- Resolve subscription status.

    if current_term is not null then

        subscription_status :=

            case

                when current_term->>'billing_period'
                    = 'trial'
                then 'trial'

                else 'active'

            end;

    elsif exists (

        select 1

        from studioflow_commercial.workspace_terms

        where owner_id = actor
          and starts_at <= now()

    ) then

        subscription_status := 'expired';

    else

        subscription_status := 'legacy';

    end if;


    -- Effective plan permissions.

    effective :=
        studioflow_commercial.effective_entitlements(
            actor
        );


    -- Read subscription history.

    select coalesce(

        jsonb_agg(
            to_jsonb(h)
            order by h.starts_at desc
        ),

        '[]'::jsonb

    )

    into subscription_history

    from (

        select

            t.id,
            p.plan_key,
            p.version,
            p.billing_period,
            p.price_paise,
            p.currency,
            t.starts_at,
            t.ends_at

        from studioflow_commercial.workspace_terms t

        join studioflow_commercial.plan_versions p
            on p.id = t.plan_version_id

        where t.owner_id = actor

        order by t.starts_at desc

        limit 100

    ) h;


    -- Verified subscription payment history.

    select coalesce(

        jsonb_agg(
            to_jsonb(h)
            order by h.verified_at desc, h.id desc
        ),

        '[]'::jsonb

    )

    into payment_history

    from (

        select

            e.id,

            e.provider,

            e.provider_reference,

            e.entry_kind,

            e.amount_paise,

            e.currency,

            e.verified_at,

            e.workspace_term_id,

            p.plan_key,

            p.billing_period

        from
            studioflow_commercial.subscription_payment_events e

        join studioflow_commercial.workspace_terms t

            on t.id = e.workspace_term_id

            and t.owner_id = e.owner_id

        join studioflow_commercial.plan_versions p

            on p.id = t.plan_version_id

        where e.owner_id = actor

        order by e.verified_at desc, e.id desc

        limit 100

    ) h;


    -- Current active employee usage.

    select count(*)

    into active_staff

    from public.studioflow_staff_members

    where owner_id = actor

      and user_id <> actor

      and is_active = true;


    -- Owner billing profile.

    select to_jsonb(b) - 'owner_id'

    into billing_details

    from studioflow_commercial.billing_profiles b

    where b.owner_id = actor;


    -- Return real database records.

    return jsonb_build_object(

        'status',
        subscription_status,

        'current_term',
        current_term,

        'entitlements',
        effective,

        'trial_eligible',
        studioflow_commercial.trial_eligible(actor),

        'history',
        subscription_history,

        'payments',
        payment_history,

        'billing_profile',
        billing_details,

        'usage',

        jsonb_build_object(

            'active_staff',
            active_staff,

            'staff_limit',

            effective
                -> 'limits'
                -> 'active_staff'
                -> 'maximum'

        ),

        'commission_bps',

        case
            when effective->>'commission_bps' = '0'
            then 0
            else null
        end

    );

end;
$function$;


CREATE OR REPLACE FUNCTION studioflow_private.save_billing_profile(p_legal_name text, p_gstin text, p_billing_address text, p_state_code text, p_postal_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare

    actor uuid := auth.uid();
    result jsonb;

begin

    if actor is null
        or not public.studioflow_is_salon_owner(actor)
    then

        raise exception 'WORKSPACE_ACCESS_DENIED'
            using errcode = '42501';

    end if;


    insert into studioflow_commercial.billing_profiles
    (
        owner_id,
        legal_name,
        gstin,
        billing_address,
        state_code,
        postal_code,
        updated_at
    )

    values
    (
        actor,
        btrim(p_legal_name),
        nullif(upper(btrim(p_gstin)), ''),
        btrim(p_billing_address),
        btrim(p_state_code),
        btrim(p_postal_code),
        now()
    )

    on conflict (owner_id)

    do update set

        legal_name = excluded.legal_name,

        gstin = excluded.gstin,

        billing_address = excluded.billing_address,

        state_code = excluded.state_code,

        postal_code = excluded.postal_code,

        updated_at = now()

    returning to_jsonb(billing_profiles.*)
        - 'owner_id'

    into result;


    return result;

end;
$function$;


CREATE OR REPLACE FUNCTION public.studioflow_create_subscription_order(p_owner uuid, p_plan text, p_period text, p_request_key uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
    select studioflow_commercial.create_subscription_order(
        p_owner,
        p_plan,
        p_period,
        p_request_key
    );
$function$;


CREATE OR REPLACE FUNCTION public.studioflow_claim_subscription_order(p_order uuid, p_owner uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$

    select
        studioflow_commercial.claim_subscription_order(
            p_order,
            p_owner
        );

$function$;


CREATE OR REPLACE FUNCTION public.studioflow_bind_subscription_order(p_order uuid, p_provider_order text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
    select studioflow_commercial.bind_subscription_order(
        p_order,
        p_provider_order
    );
$function$;


CREATE OR REPLACE FUNCTION public.studioflow_activate_paid_subscription(p_provider_order text, p_provider_payment text, p_amount_paise bigint, p_currency text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
    select studioflow_commercial.activate_paid_subscription(
        p_provider_order,
        p_provider_payment,
        p_amount_paise,
        p_currency
    );
$function$;


CREATE OR REPLACE FUNCTION public.studioflow_activate_trial(p_plan text DEFAULT 'standard'::text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
    select studioflow_private.activate_trial(p_plan);
$function$;


CREATE OR REPLACE FUNCTION public.studioflow_owner_billing()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$

    select studioflow_private.owner_billing();

$function$;


CREATE OR REPLACE FUNCTION public.studioflow_save_billing_profile(p_legal_name text, p_gstin text, p_billing_address text, p_state_code text, p_postal_code text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$

    select studioflow_private.save_billing_profile(

        p_legal_name,
        p_gstin,
        p_billing_address,
        p_state_code,
        p_postal_code

    );

$function$;


-- The order claim is a two-minute lease. A crashed or timed-out API call can be
-- reclaimed, and Razorpay receipt uniqueness is used for provider-side dedupe.

revoke all on function studioflow_commercial.create_subscription_order(uuid,text,text,uuid) from public, anon, authenticated, service_role;
revoke all on function studioflow_commercial.claim_subscription_order(uuid,uuid) from public, anon, authenticated, service_role;
revoke all on function studioflow_commercial.bind_subscription_order(uuid,text) from public, anon, authenticated, service_role;
revoke all on function studioflow_commercial.activate_paid_subscription(text,text,bigint,text) from public, anon, authenticated, service_role;
revoke all on function studioflow_commercial.effective_entitlements(uuid) from public, anon, authenticated, service_role;
revoke all on function studioflow_commercial.trial_eligible(uuid) from public, anon, authenticated, service_role;
revoke all on function studioflow_private.activate_trial(text) from public, anon, authenticated, service_role;
revoke all on function studioflow_private.owner_billing() from public, anon, authenticated, service_role;
revoke all on function studioflow_private.save_billing_profile(text,text,text,text,text) from public, anon, authenticated, service_role;
revoke all on function public.studioflow_create_subscription_order(uuid,text,text,uuid) from public, anon, authenticated, service_role;
revoke all on function public.studioflow_claim_subscription_order(uuid,uuid) from public, anon, authenticated, service_role;
revoke all on function public.studioflow_bind_subscription_order(uuid,text) from public, anon, authenticated, service_role;
revoke all on function public.studioflow_activate_paid_subscription(text,text,bigint,text) from public, anon, authenticated, service_role;
revoke all on function public.studioflow_activate_trial(text) from public, anon, authenticated, service_role;
revoke all on function public.studioflow_owner_billing() from public, anon, authenticated, service_role;
revoke all on function public.studioflow_save_billing_profile(text,text,text,text,text) from public, anon, authenticated, service_role;

grant execute on function studioflow_commercial.create_subscription_order(uuid,text,text,uuid) to service_role;
grant execute on function studioflow_commercial.claim_subscription_order(uuid,uuid) to service_role;
grant execute on function studioflow_commercial.bind_subscription_order(uuid,text) to service_role;
grant execute on function studioflow_commercial.activate_paid_subscription(text,text,bigint,text) to service_role;
grant execute on function studioflow_commercial.effective_entitlements(uuid) to service_role;
grant execute on function studioflow_commercial.trial_eligible(uuid) to service_role;
grant execute on function studioflow_private.activate_trial(text) to authenticated, service_role;
grant execute on function studioflow_private.owner_billing() to authenticated, service_role;
grant execute on function studioflow_private.save_billing_profile(text,text,text,text,text) to authenticated, service_role;
grant execute on function public.studioflow_create_subscription_order(uuid,text,text,uuid) to service_role;
grant execute on function public.studioflow_claim_subscription_order(uuid,uuid) to service_role;
grant execute on function public.studioflow_bind_subscription_order(uuid,text) to service_role;
grant execute on function public.studioflow_activate_paid_subscription(text,text,bigint,text) to service_role;
grant execute on function public.studioflow_activate_trial(text) to authenticated, service_role;
grant execute on function public.studioflow_owner_billing() to authenticated, service_role;
grant execute on function public.studioflow_save_billing_profile(text,text,text,text,text) to authenticated, service_role;


commit;
