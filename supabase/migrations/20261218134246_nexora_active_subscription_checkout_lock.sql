-- Prevent paid or test checkout orders while an active subscription term exists.
-- The Edge Function returns the customer-facing plan and expiry message; these
-- database triggers close the race between the status lookup and order insert.

begin;

create or replace function studioflow_commercial.reject_active_subscription_checkout_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  active_plan_key text;
begin
  select p.plan_key
    into active_plan_key
    from studioflow_commercial.active_workspace_term(new.owner_id, clock_timestamp()) t
    join studioflow_commercial.plan_versions p
      on p.id = t.plan_version_id
   where p.billing_period in ('trial', 'days_30', 'annual')
   limit 1;

  if active_plan_key is not null then
    raise exception 'ACTIVE_SUBSCRIPTION_LOCKED'
      using errcode = 'P0001';
  end if;

  return new;
end;
$function$;

revoke all on function studioflow_commercial.reject_active_subscription_checkout_order()
  from public, anon, authenticated, service_role;

drop trigger if exists subscription_orders_active_term_guard
  on studioflow_commercial.subscription_orders;
create trigger subscription_orders_active_term_guard
  before insert on studioflow_commercial.subscription_orders
  for each row
  execute function studioflow_commercial.reject_active_subscription_checkout_order();

drop trigger if exists subscription_test_orders_active_term_guard
  on studioflow_commercial.subscription_test_orders;
create trigger subscription_test_orders_active_term_guard
  before insert on studioflow_commercial.subscription_test_orders
  for each row
  execute function studioflow_commercial.reject_active_subscription_checkout_order();

comment on function studioflow_commercial.reject_active_subscription_checkout_order()
  is 'Rejects live and TEST subscription order inserts while the owner has an active trial, monthly, or annual term.';



-- Resolve an idempotent order before checking the owner's active subscription.
-- A processed order is returned to the Edge Function for its do-not-pay-again
-- response. An open order is reusable only while no active term exists. For a
-- new request, the active-term check runs before the underlying INSERT; the
-- table triggers above remain the final race guard.
create or replace function public.studioflow_create_subscription_order(
  p_owner uuid,
  p_plan text,
  p_period text,
  p_request_key uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  existing_order studioflow_commercial.subscription_orders%rowtype;
begin
  if p_owner is null or p_request_key is null
     or p_plan is null or p_period is null then
    raise exception 'INVALID_SUBSCRIPTION_REQUEST';
  end if;

  perform 1
    from public.studioflow_accounts
   where user_id = p_owner
   for update;
  if not found then
    raise exception 'WORKSPACE_NOT_FOUND';
  end if;

  select *
    into existing_order
    from studioflow_commercial.subscription_orders
   where owner_id = p_owner
     and request_key = p_request_key
   for update;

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

    if existing_order.status in ('created', 'pending', 'refund_required')
       and exists (
         select 1
           from studioflow_commercial.active_workspace_term(p_owner, clock_timestamp()) term
           join studioflow_commercial.plan_versions plan
             on plan.id = term.plan_version_id
          where plan.billing_period in ('trial', 'days_30', 'annual')
       ) then
      raise exception 'ACTIVE_SUBSCRIPTION_LOCKED'
        using errcode = 'P0001';
    end if;

    return to_jsonb(existing_order);
  end if;

  if exists (
    select 1
      from studioflow_commercial.active_workspace_term(p_owner, clock_timestamp()) term
      join studioflow_commercial.plan_versions plan
        on plan.id = term.plan_version_id
     where plan.billing_period in ('trial', 'days_30', 'annual')
  ) then
    raise exception 'ACTIVE_SUBSCRIPTION_LOCKED'
      using errcode = 'P0001';
  end if;

  return studioflow_commercial.create_subscription_order(
    p_owner, p_plan, p_period, p_request_key
  );
end;
$function$;

create or replace function public.studioflow_create_subscription_test_order(
  p_owner uuid,
  p_plan text,
  p_period text,
  p_request_key uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  existing_order studioflow_commercial.subscription_test_orders%rowtype;
begin
  if p_owner is null or p_request_key is null
     or p_plan is null or p_period is null then
    raise exception 'INVALID_SUBSCRIPTION_TEST_REQUEST';
  end if;

  perform 1
    from public.studioflow_accounts
   where user_id = p_owner
   for update;
  if not found then
    raise exception 'WORKSPACE_NOT_FOUND';
  end if;

  select *
    into existing_order
    from studioflow_commercial.subscription_test_orders
   where owner_id = p_owner
     and request_key = p_request_key
   for update;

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

    if existing_order.status in ('created', 'pending')
       and exists (
         select 1
           from studioflow_commercial.active_workspace_term(p_owner, clock_timestamp()) term
           join studioflow_commercial.plan_versions plan
             on plan.id = term.plan_version_id
          where plan.billing_period in ('trial', 'days_30', 'annual')
       ) then
      raise exception 'ACTIVE_SUBSCRIPTION_LOCKED'
        using errcode = 'P0001';
    end if;

    return to_jsonb(existing_order);
  end if;

  if exists (
    select 1
      from studioflow_commercial.active_workspace_term(p_owner, clock_timestamp()) term
      join studioflow_commercial.plan_versions plan
        on plan.id = term.plan_version_id
     where plan.billing_period in ('trial', 'days_30', 'annual')
  ) then
    raise exception 'ACTIVE_SUBSCRIPTION_LOCKED'
      using errcode = 'P0001';
  end if;

  return studioflow_commercial.create_subscription_test_order(
    p_owner, p_plan, p_period, p_request_key
  );
end;
$function$;

revoke all on function public.studioflow_create_subscription_order(uuid, text, text, uuid)
  from public, anon, authenticated;
revoke all on function public.studioflow_create_subscription_test_order(uuid, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.studioflow_create_subscription_order(uuid, text, text, uuid)
  to service_role;
grant execute on function public.studioflow_create_subscription_test_order(uuid, text, text, uuid)
  to service_role;

commit;
