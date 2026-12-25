-- Expose immutable paid-order or recurring-charge/billing/tax context to the
-- server-only invoice generator. Invoice creation must not reconstruct legal or
-- tax facts from a mutable current profile after a snapshot has been recorded.
begin;

alter table studioflow_commercial.razorpay_subscription_charges
  add column if not exists billing_profile_snapshot jsonb,
  add column if not exists tax_snapshot jsonb;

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
    'provider_invoice_id', recurring_charge.provider_invoice_id,
    'invoice_source', case when order_row.id is not null then 'prepaid_order' else 'recurring_charge' end,
    'payment_amount_paise', event.amount_paise,
    'payment_currency', event.currency,
    'paid_at', event.verified_at,
    'plan_key', plan.plan_key,
    'plan_version', plan.version,
    'billing_period', plan.billing_period,
    'plan_price_paise', plan.price_paise,
    'term_starts_at', term.starts_at,
    'term_ends_at', term.ends_at,
    'billing_profile_snapshot', case
      when order_row.id is not null then order_row.billing_snapshot - 'commercial'
      when recurring_charge.billing_profile_snapshot is not null then recurring_charge.billing_profile_snapshot
      when current_profile.owner_id is not null then jsonb_build_object(
        'legal_name', current_profile.legal_name,
        'gstin', current_profile.gstin,
        'billing_address', current_profile.billing_address,
        'state_code', current_profile.state_code,
        'postal_code', current_profile.postal_code
      )
      else null
    end,
    'commercial_snapshot', order_row.billing_snapshot->'commercial',
    'tax_snapshot', case
      when order_row.id is not null then order_row.billing_snapshot#>'{commercial,tax}'
      else recurring_charge.tax_snapshot
    end
  ) into result
  from studioflow_commercial.subscription_payment_events event
  join studioflow_commercial.workspace_terms term
    on term.id = event.workspace_term_id and term.owner_id = event.owner_id
  join studioflow_commercial.plan_versions plan
    on plan.id = term.plan_version_id
  left join studioflow_commercial.subscription_orders order_row
    on order_row.owner_id = event.owner_id
   and order_row.workspace_term_id = term.id
   and order_row.provider_payment_id = event.provider_reference
   and order_row.status = 'captured'
   and order_row.plan_version_id = term.plan_version_id
   and order_row.amount_paise = event.amount_paise
   and order_row.currency = event.currency
  left join studioflow_commercial.razorpay_subscription_charges recurring_charge
    on recurring_charge.payment_event_id = event.id
   and recurring_charge.workspace_term_id = term.id
   and recurring_charge.provider_payment_id = event.provider_reference
   and recurring_charge.amount_paise = event.amount_paise
   and recurring_charge.currency = event.currency
   and recurring_charge.environment = 'live'
  left join studioflow_commercial.billing_profiles current_profile
    on current_profile.owner_id = event.owner_id
  where event.provider = 'razorpay'
    and event.provider_reference = p_provider_payment_id
    and event.entry_kind = 'capture'
    and event.amount_paise = plan.price_paise
    and event.currency = plan.currency
    and (order_row.id is not null or recurring_charge.id is not null)
  limit 1;
  return result;
end;
$function$;

-- A recurring capture has no checkout order row. On its first invoice attempt,
-- freeze the current complete recipient profile alongside the validated tax
-- breakdown on the matched charge. Later retries read these values and never
-- silently replace the original snapshot.
create or replace function studioflow_commercial.record_subscription_recurring_invoice_context(
  p_provider_payment_id text,
  p_tax_snapshot jsonb
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_charge studioflow_commercial.razorpay_subscription_charges%rowtype;
  v_event studioflow_commercial.subscription_payment_events%rowtype;
  v_term studioflow_commercial.workspace_terms%rowtype;
  v_plan studioflow_commercial.plan_versions%rowtype;
  v_profile studioflow_commercial.billing_profiles%rowtype;
  v_profile_snapshot jsonb;
begin
  if p_provider_payment_id is null or p_provider_payment_id !~ '^pay_[A-Za-z0-9]+$'
     or jsonb_typeof(p_tax_snapshot) is distinct from 'object'
     or p_tax_snapshot->>'status' is distinct from 'verified' then
    raise exception 'INVALID_RECURRING_INVOICE_CONTEXT' using errcode = '22023';
  end if;

  select c.* into v_charge
    from studioflow_commercial.razorpay_subscription_charges c
   where c.provider_payment_id = p_provider_payment_id
     and c.environment = 'live'
   for update;
  if not found then raise exception 'RECURRING_CHARGE_NOT_FOUND'; end if;

  select e.* into v_event
    from studioflow_commercial.subscription_payment_events e
   where e.id = v_charge.payment_event_id
     and e.provider = 'razorpay'
     and e.provider_reference = p_provider_payment_id
     and e.entry_kind = 'capture'
     and e.workspace_term_id = v_charge.workspace_term_id
     and e.amount_paise = v_charge.amount_paise
     and e.currency = v_charge.currency;
  if not found then raise exception 'RECURRING_CAPTURE_NOT_MATCHED'; end if;

  if v_charge.billing_profile_snapshot is not null or v_charge.tax_snapshot is not null then
    if v_charge.billing_profile_snapshot is null or v_charge.tax_snapshot is null then
      raise exception 'RECURRING_INVOICE_SNAPSHOT_INCOMPLETE';
    end if;
    return jsonb_build_object(
      'payment_event_id', v_event.id,
      'billing_profile_snapshot', v_charge.billing_profile_snapshot,
      'tax_snapshot', v_charge.tax_snapshot,
      'already_recorded', true
    );
  end if;

  select * into v_term from studioflow_commercial.workspace_terms
   where id = v_charge.workspace_term_id and owner_id = v_event.owner_id;
  if not found then raise exception 'RECURRING_TERM_NOT_MATCHED'; end if;
  select * into v_plan from studioflow_commercial.plan_versions
   where id = v_term.plan_version_id;
  if not found or v_plan.price_paise <> v_event.amount_paise
     or v_plan.currency <> v_event.currency
     or v_plan.billing_period not in ('days_30','annual') then
    raise exception 'RECURRING_PLAN_NOT_MATCHED';
  end if;
  select * into v_profile from studioflow_commercial.billing_profiles
   where owner_id = v_event.owner_id;
  if not found or length(btrim(v_profile.legal_name)) < 2
     or length(btrim(v_profile.billing_address)) < 5
     or v_profile.state_code <> all(array['01','02','03','04','05','06','07','08','09','10','11','12','13','14','15','16','17','18','19','20','21','22','23','24','26','27','29','30','31','32','33','34','35','36','37','38']::text[])
     or v_profile.postal_code !~ '^[1-9][0-9]{5}$'
     or p_tax_snapshot->>'recipient_state_code' is distinct from v_profile.state_code
     or (coalesce(v_profile.gstin,'') <> '' and
         (v_profile.gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
          or left(v_profile.gstin,2) <> v_profile.state_code)) then
    raise exception 'RECURRING_RECIPIENT_BILLING_PROFILE_INVALID';
  end if;
  if (p_tax_snapshot->>'gross_paise')::bigint is distinct from v_event.amount_paise then
    raise exception 'RECURRING_TAX_AMOUNT_MISMATCH';
  end if;

  v_profile_snapshot := jsonb_build_object(
    'legal_name', v_profile.legal_name,
    'gstin', v_profile.gstin,
    'billing_address', v_profile.billing_address,
    'state_code', v_profile.state_code,
    'postal_code', v_profile.postal_code
  );
  update studioflow_commercial.razorpay_subscription_charges
     set billing_profile_snapshot = v_profile_snapshot,
         tax_snapshot = p_tax_snapshot
   where id = v_charge.id
     and billing_profile_snapshot is null
     and tax_snapshot is null;

  select c.* into v_charge from studioflow_commercial.razorpay_subscription_charges c
   where c.id = v_charge.id;
  if v_charge.billing_profile_snapshot is null or v_charge.tax_snapshot is null then
    raise exception 'RECURRING_INVOICE_SNAPSHOT_SAVE_FAILED';
  end if;
  return jsonb_build_object(
    'payment_event_id', v_event.id,
    'billing_profile_snapshot', v_charge.billing_profile_snapshot,
    'tax_snapshot', v_charge.tax_snapshot,
    'already_recorded', false
  );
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

create or replace function studioflow_commercial.get_subscription_billing_profile_for_checkout(
  p_owner_id uuid
) returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select to_jsonb(profile) - 'owner_id'
    from studioflow_commercial.billing_profiles profile
   where profile.owner_id = p_owner_id
$function$;

create or replace function public.get_subscription_billing_profile_for_checkout(
  p_owner_id uuid
) returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select studioflow_commercial.get_subscription_billing_profile_for_checkout(p_owner_id)
$function$;

create or replace function public.record_subscription_recurring_invoice_context(
  p_provider_payment_id text,
  p_tax_snapshot jsonb
) returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select studioflow_commercial.record_subscription_recurring_invoice_context(p_provider_payment_id,p_tax_snapshot)
$function$;

revoke all on function studioflow_commercial.get_subscription_invoice_generation_context(text)
  from public, anon, authenticated, service_role;
revoke all on function public.get_subscription_invoice_generation_context(text)
  from public, anon, authenticated, service_role;
revoke all on function studioflow_commercial.get_subscription_billing_profile_for_checkout(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.get_subscription_billing_profile_for_checkout(uuid)
  from public, anon, authenticated, service_role;
revoke all on function studioflow_commercial.record_subscription_recurring_invoice_context(text,jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.record_subscription_recurring_invoice_context(text,jsonb)
  from public, anon, authenticated, service_role;
grant execute on function studioflow_commercial.get_subscription_invoice_generation_context(text)
  to service_role;
grant execute on function public.get_subscription_invoice_generation_context(text) to service_role;
grant execute on function studioflow_commercial.get_subscription_billing_profile_for_checkout(uuid)
  to service_role;
grant execute on function public.get_subscription_billing_profile_for_checkout(uuid) to service_role;
grant execute on function studioflow_commercial.record_subscription_recurring_invoice_context(text,jsonb)
  to service_role;
grant execute on function public.record_subscription_recurring_invoice_context(text,jsonb) to service_role;

commit;
