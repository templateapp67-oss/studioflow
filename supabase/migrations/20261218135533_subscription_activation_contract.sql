begin;

-- The commercial activation RPC already commits the verified capture, immutable
-- workspace term, order link, audit event and its term/payment outbox triggers in
-- one transaction. This migration makes its canonical renewal contract visible
-- to the owner APIs without introducing a parallel subscription ledger.

create or replace function public.studioflow_activate_paid_subscription(
  p_provider_order text,
  p_provider_payment text,
  p_amount_paise bigint,
  p_currency text
) returns jsonb
language plpgsql
set search_path = ''
as $function$
declare
  activation jsonb;
  canonical_term jsonb;
  term_id uuid;
begin
  activation := studioflow_commercial.activate_paid_subscription(
    p_provider_order,p_provider_payment,p_amount_paise,p_currency
  );
  if coalesce((activation->>'success')::boolean,false) then
    term_id := (activation->>'term_id')::uuid;
    select jsonb_build_object(
      'id',term.id,
      'owner_id',term.owner_id,
      'plan_key',plan.plan_key,
      'plan_version',plan.version,
      'billing_period',plan.billing_period,
      'price_paise',plan.price_paise,
      'currency',plan.currency,
      'entitlements',plan.entitlements,
      'starts_at',term.starts_at,
      'ends_at',term.ends_at,
      'remaining_days',case when term.ends_at is null then null else greatest(
        0,pg_catalog.ceil(extract(epoch from (term.ends_at-pg_catalog.now()))/86400)
      ) end,
      'payment_mode',case when pg_catalog.starts_with(term.request_key,'subscription:order_')
        then 'prepaid' else 'recurring_mandate' end,
      'manual_renewal_due_at',case when pg_catalog.starts_with(term.request_key,'subscription:order_')
        then term.ends_at else null end
    ) into canonical_term
      from studioflow_commercial.workspace_terms term
      join studioflow_commercial.plan_versions plan on plan.id=term.plan_version_id
     where term.id=term_id;
    if canonical_term is null then raise exception 'ACTIVATED_TERM_NOT_FOUND'; end if;
    activation := activation || jsonb_build_object('canonical_term',canonical_term);
  end if;
  return activation;
end;
$function$;

revoke all on function public.studioflow_activate_paid_subscription(text,text,bigint,text)
  from public,anon,authenticated,service_role;
grant execute on function public.studioflow_activate_paid_subscription(text,text,bigint,text)
  to service_role;

create or replace function public.studioflow_owner_billing()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  actor uuid := auth.uid();
  result jsonb;
  current_term jsonb;
  term_id uuid;
  term_request_key text;
  next_debit timestamptz;
  payment_mode text := 'none';
begin
  if actor is null or not public.studioflow_is_salon_owner(actor) then
    raise exception 'WORKSPACE_ACCESS_DENIED' using errcode = '42501';
  end if;
  -- Preserve the existing owner authorization and all existing usage/history
  -- fields returned by the authoritative billing RPC.
  result := studioflow_private.owner_billing();
  current_term := result->'current_term';
  if current_term is null or current_term = 'null'::jsonb then
    return result || jsonb_build_object('renewal', jsonb_build_object(
      'payment_mode', 'none', 'manual_renewal_due_at', null,
      'next_scheduled_debit_at', null, 'recurring_mandate_verified', false
    ));
  end if;
  term_id := (current_term->>'id')::uuid;

  select t.request_key into term_request_key
    from studioflow_commercial.workspace_terms t
   where t.id = term_id and t.owner_id = actor;
  if term_request_key is null then
    raise exception 'OWNER_BILLING_TERM_NOT_FOUND';
  end if;

  if current_term->>'billing_period' = 'trial' then
    payment_mode := 'trial';
  elsif pg_catalog.starts_with(term_request_key, 'subscription:order_') then
    payment_mode := 'prepaid';
  elsif pg_catalog.starts_with(term_request_key, 'razorpay-subscription:live:') then
    select max(charge.provider_period_end) into next_debit
      from studioflow_commercial.razorpay_subscription_charges charge
      join studioflow_commercial.razorpay_subscription_mappings mapping
        on mapping.id = charge.mapping_id
       and mapping.owner_id = actor
       and mapping.environment = 'live'
       and mapping.status = 'active'
       and mapping.plan_version_id = (
         select t.plan_version_id from studioflow_commercial.workspace_terms t
          where t.id = term_id and t.owner_id = actor
       )
     where charge.workspace_term_id = term_id
       and charge.environment = 'live'
       and charge.provider_period_end > pg_catalog.now();
    payment_mode := case when next_debit is null
      then 'recurring_unverified' else 'recurring_mandate' end;
  else
    payment_mode := 'unknown';
  end if;

  current_term := current_term || jsonb_build_object(
    'payment_mode', payment_mode,
    'manual_renewal_due_at', case when payment_mode = 'prepaid'
      then current_term->'ends_at' else 'null'::jsonb end,
    'next_scheduled_debit_at', case when payment_mode = 'recurring_mandate'
      then to_jsonb(next_debit) else 'null'::jsonb end,
    'recurring_mandate_verified', payment_mode = 'recurring_mandate'
  );
  result := jsonb_set(result, '{current_term}', current_term, false);
  return result || jsonb_build_object('renewal', jsonb_build_object(
    'payment_mode', payment_mode,
    'manual_renewal_due_at', current_term->'manual_renewal_due_at',
    'next_scheduled_debit_at', current_term->'next_scheduled_debit_at',
    'recurring_mandate_verified', payment_mode = 'recurring_mandate'
  ));
end;
$function$;

revoke all on function public.studioflow_owner_billing() from public,anon,authenticated,service_role;
grant execute on function public.studioflow_owner_billing() to authenticated,service_role;

-- Receipt details are read from the canonical paid term and payment ledger.
-- Include the exact purchased plan version/entitlements, server-calculated
-- remaining days, and the correct renewal mode. Recurring receipts are accepted
-- only when backed by an existing live recurring charge/mapping pair.
create or replace function public.get_subscription_payment_receipt_context(
  p_provider_payment_id text
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_result jsonb;
begin
  if v_actor is null or not public.studioflow_is_salon_owner(v_actor) then
    raise exception 'WORKSPACE_ACCESS_DENIED' using errcode = '42501';
  end if;
  if p_provider_payment_id is null or p_provider_payment_id !~ '^pay_[A-Za-z0-9]+$' then
    raise exception 'INVALID_PAYMENT_REFERENCE' using errcode = '22023';
  end if;

  -- Common prepaid purchase: only the canonical order/capture/term joins are
  -- needed. Keep this path independent of recurring-mandate tables.
  select jsonb_build_object(
    'payment_id', e.provider_reference,
    'order_id', o.provider_order_id,
    'provider_invoice_id', null,
    'payment_source', 'prepaid_order',
    'amount_paise', e.amount_paise,
    'currency', e.currency,
    'paid_at', e.verified_at,
    'plan_key', plan.plan_key,
    'plan_version', plan.version,
    'price_paise', plan.price_paise,
    'billing_period', plan.billing_period,
    'entitlements', plan.entitlements,
    'starts_at', term.starts_at,
    'ends_at', term.ends_at,
    'remaining_days', case when term.ends_at is null then null else greatest(
      0, pg_catalog.ceil(extract(epoch from (term.ends_at - pg_catalog.now())) / 86400)
    ) end,
    'manual_renewal_due_at', case when plan.billing_period in ('days_30','annual')
      then term.ends_at else null end,
    'recurring_mandate_verified', false,
    'next_scheduled_debit_at', null,
    'tax_invoice', jsonb_build_object(
      'status', case
        when invoice.id is null then 'not_issued'
        when invoice.owner_id = e.owner_id
          and invoice.workspace_term_id = term.id
          and invoice.gross_paise = e.amount_paise
          and invoice.currency = e.currency
          and invoice.invoice_number is not null
          and invoice.issued_at is not null then 'issued'
        else 'not_confirmed'
      end,
      'invoice_number', invoice.invoice_number,
      'issued_at', invoice.issued_at,
      'pdf_available', invoice.pdf_storage_path is not null
    )
  ) into v_result
  from studioflow_commercial.subscription_payment_events e
  join studioflow_commercial.workspace_terms term
    on term.id = e.workspace_term_id and term.owner_id = e.owner_id
  join studioflow_commercial.plan_versions plan
    on plan.id = term.plan_version_id
  join studioflow_commercial.subscription_orders o
    on o.owner_id = e.owner_id
   and o.workspace_term_id = term.id
   and o.provider_payment_id = e.provider_reference
   and o.plan_version_id = term.plan_version_id
   and o.amount_paise = e.amount_paise
   and o.currency = e.currency
   and o.provider_order_id is not null
   and o.status = 'captured'
  left join studioflow_commercial.subscription_invoices invoice
    on invoice.payment_event_id = e.id and invoice.environment = 'live'
  where e.owner_id = v_actor
    and e.provider = 'razorpay'
    and e.provider_reference = p_provider_payment_id
    and e.entry_kind = 'capture'
    and e.amount_paise = plan.price_paise
    and e.currency = plan.currency
  order by invoice.issued_at desc nulls last
  limit 1;
  if v_result is not null then return v_result; end if;

  -- Recurring receipts have no checkout-order row; accept one only when its
  -- payment event is linked to an existing verified live mandate charge.
  select jsonb_build_object(
    'payment_id', e.provider_reference,
    'order_id', null,
    'provider_invoice_id', charge.provider_invoice_id,
    'payment_source', 'recurring_mandate',
    'amount_paise', e.amount_paise,
    'currency', e.currency,
    'paid_at', e.verified_at,
    'plan_key', plan.plan_key,
    'plan_version', plan.version,
    'price_paise', plan.price_paise,
    'billing_period', plan.billing_period,
    'entitlements', plan.entitlements,
    'starts_at', term.starts_at,
    'ends_at', term.ends_at,
    'remaining_days', case when term.ends_at is null then null else greatest(
      0, pg_catalog.ceil(extract(epoch from (term.ends_at - pg_catalog.now())) / 86400)
    ) end,
    'manual_renewal_due_at', null,
    'recurring_mandate_verified', mapping.status = 'active',
    'next_scheduled_debit_at', case when mapping.status = 'active' then (
      select max(next_charge.provider_period_end)
        from studioflow_commercial.razorpay_subscription_charges next_charge
       where next_charge.mapping_id = mapping.id
         and next_charge.environment = 'live'
         and next_charge.provider_period_end > pg_catalog.now()
    ) else null end,
    'tax_invoice', jsonb_build_object(
      'status', case
        when invoice.id is null then 'not_issued'
        when invoice.owner_id = e.owner_id
          and invoice.workspace_term_id = term.id
          and invoice.gross_paise = e.amount_paise
          and invoice.currency = e.currency
          and invoice.invoice_number is not null
          and invoice.issued_at is not null then 'issued'
        else 'not_confirmed'
      end,
      'invoice_number', invoice.invoice_number,
      'issued_at', invoice.issued_at,
      'pdf_available', invoice.pdf_storage_path is not null
    )
  ) into v_result
  from studioflow_commercial.subscription_payment_events e
  join studioflow_commercial.workspace_terms term
    on term.id = e.workspace_term_id and term.owner_id = e.owner_id
  join studioflow_commercial.plan_versions plan
    on plan.id = term.plan_version_id
  join studioflow_commercial.razorpay_subscription_charges charge
    on charge.payment_event_id = e.id and charge.workspace_term_id = term.id
   and charge.environment = 'live'
   and charge.amount_paise = e.amount_paise and charge.currency = e.currency
  join studioflow_commercial.razorpay_subscription_mappings mapping
    on mapping.id = charge.mapping_id and mapping.owner_id = e.owner_id
   and mapping.plan_version_id = term.plan_version_id
   and mapping.environment = 'live'
  left join studioflow_commercial.subscription_invoices invoice
    on invoice.payment_event_id = e.id and invoice.environment = 'live'
  where e.owner_id = v_actor
    and e.provider = 'razorpay'
    and e.provider_reference = p_provider_payment_id
    and e.entry_kind = 'capture'
    and e.amount_paise = plan.price_paise
    and e.currency = plan.currency
  order by invoice.issued_at desc nulls last
  limit 1;

  if v_result is null then
    raise exception 'PAYMENT_RECEIPT_NOT_FOUND' using errcode = 'P0002';
  end if;
  return v_result;
end;
$function$;

revoke all on function public.get_subscription_payment_receipt_context(text) from public, anon, authenticated;
grant execute on function public.get_subscription_payment_receipt_context(text) to authenticated;

commit;
