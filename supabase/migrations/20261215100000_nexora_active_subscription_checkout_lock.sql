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

commit;
