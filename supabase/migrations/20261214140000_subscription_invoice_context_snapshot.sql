-- Section 05: expose the immutable paid-order/billing/tax snapshot to the
-- server-only invoice generator. Invoice creation must not reconstruct legal or
-- tax facts from a mutable current billing profile or current tax environment.
begin;

create or replace function studioflow_commercial.get_subscription_invoice_generation_context(
  p_provider_payment_id text
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  result jsonb;
begin
  if p_provider_payment_id is null or p_provider_payment_id !~ '^pay_[A-Za-z0-9]+$' then
    raise exception 'INVALID_PAYMENT_REFERENCE' using errcode = '22023';
  end if;

  select jsonb_build_object(
    'payment_event_id', event.id,
    'owner_id', event.owner_id,
    'workspace_term_id', term.id,
    'provider_payment_id', event.provider_reference,
    'provider_order_id', order_row.provider_order_id,
    'payment_amount_paise', event.amount_paise,
    'payment_currency', event.currency,
    'paid_at', event.verified_at,
    'plan_key', plan.plan_key,
    'plan_version', plan.version,
    'billing_period', plan.billing_period,
    'plan_price_paise', plan.price_paise,
    'term_starts_at', term.starts_at,
    'term_ends_at', term.ends_at,
    'billing_profile_snapshot', order_row.billing_snapshot - 'commercial',
    'commercial_snapshot', order_row.billing_snapshot->'commercial',
    'tax_snapshot', order_row.billing_snapshot#>'{commercial,tax}'
  ) into result
  from studioflow_commercial.subscription_payment_events event
  join studioflow_commercial.workspace_terms term
    on term.id = event.workspace_term_id and term.owner_id = event.owner_id
  join studioflow_commercial.plan_versions plan
    on plan.id = term.plan_version_id
  join studioflow_commercial.subscription_orders order_row
    on order_row.owner_id = event.owner_id
   and order_row.workspace_term_id = term.id
   and order_row.provider_payment_id = event.provider_reference
   and order_row.status = 'captured'
   and order_row.plan_version_id = term.plan_version_id
   and order_row.amount_paise = event.amount_paise
   and order_row.currency = event.currency
  where event.provider = 'razorpay'
    and event.provider_reference = p_provider_payment_id
    and event.entry_kind = 'capture'
    and event.amount_paise = plan.price_paise
    and event.currency = plan.currency
  limit 1;
  return result;
end;
$function$;

create or replace function public.get_subscription_invoice_generation_context(
  p_provider_payment_id text
) returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select studioflow_commercial.get_subscription_invoice_generation_context(p_provider_payment_id)
$function$;

revoke all on function studioflow_commercial.get_subscription_invoice_generation_context(text)
  from public, anon, authenticated, service_role;
revoke all on function public.get_subscription_invoice_generation_context(text)
  from public, anon, authenticated, service_role;
grant execute on function studioflow_commercial.get_subscription_invoice_generation_context(text)
  to service_role;
grant execute on function public.get_subscription_invoice_generation_context(text) to service_role;

commit;
