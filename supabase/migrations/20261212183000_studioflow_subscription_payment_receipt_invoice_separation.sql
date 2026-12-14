-- Separate verified subscription payment receipts from statutory tax-invoice issuance.
-- Additive only. Apply through the approved release process; do not mutate production directly.
begin;

create or replace function public.get_subscription_payment_receipt_context(
  p_provider_payment_id text
) returns jsonb language plpgsql stable security definer set search_path = ''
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

  select jsonb_build_object(
    'payment_id', e.provider_reference,
    'order_id', o.provider_order_id,
    'amount_paise', e.amount_paise,
    'currency', e.currency,
    'paid_at', e.verified_at,
    'plan_key', plan.plan_key,
    'billing_period', plan.billing_period,
    'starts_at', term.starts_at,
    'ends_at', term.ends_at,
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
  )
  into v_result
  from studioflow_commercial.subscription_payment_events e
  join studioflow_commercial.workspace_terms term
    on term.id = e.workspace_term_id and term.owner_id = e.owner_id
  join studioflow_commercial.plan_versions plan
    on plan.id = term.plan_version_id
  join studioflow_commercial.subscription_orders o
    on o.owner_id = e.owner_id
   and o.workspace_term_id = term.id
   and o.provider_payment_id = e.provider_reference
   and o.provider_order_id is not null
   and o.status = 'captured'
  left join studioflow_commercial.subscription_invoices invoice
    on invoice.payment_event_id = e.id
   and invoice.environment = 'live'
  where e.owner_id = v_actor
    and e.provider = 'razorpay'
    and e.provider_reference = p_provider_payment_id
    and e.entry_kind = 'capture'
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

create or replace function public.studioflow_email_claim(
  p_event_key text,
  p_kind text,
  p_recipient_email text,
  p_email_payload jsonb,
  p_booking_id uuid default null,
  p_payment_id text default null
) returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_id uuid;
  v_status text;
  v_retryable boolean;
  v_attachments jsonb;
begin
  if p_event_key is null
     or length(btrim(p_event_key)) < 1
     or length(p_event_key) > 200
     or p_kind is null
     or p_kind not in ('booking_confirmation','booking_reminder','payment_receipt','subscription_payment_success')
     or p_recipient_email is null
     or lower(btrim(p_recipient_email)) !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
     or p_email_payload is null
     or jsonb_typeof(p_email_payload) is distinct from 'object'
     or coalesce(length(btrim(p_email_payload->>'subject')),0) < 1
     or coalesce(length(btrim(p_email_payload->>'html')),0) < 1
     or coalesce(length(btrim(p_email_payload->>'text')),0) < 1 then
    raise exception 'Invalid transactional email request' using errcode = '22023';
  end if;

  if p_kind = 'subscription_payment_success' then
    if p_payment_id is null
       or p_payment_id !~ '^pay_[A-Za-z0-9]+$'
       or btrim(p_event_key) <> 'subscription-payment-success/' || p_payment_id then
      raise exception 'Subscription receipt payment reference is invalid' using errcode = '22023';
    end if;
    v_attachments := case
      when not (p_email_payload ? 'attachments') or p_email_payload->'attachments' = 'null'::jsonb then '[]'::jsonb
      else p_email_payload->'attachments'
    end;
    if jsonb_typeof(v_attachments) is distinct from 'array' or jsonb_array_length(v_attachments) > 1 then
      raise exception 'Subscription receipt allows at most one private tax invoice PDF' using errcode = '22023';
    end if;
    if jsonb_array_length(v_attachments) = 1 then
      if v_attachments #>> '{0,bucket}' is distinct from 'subscription-invoices'
         or v_attachments #>> '{0,contentType}' is distinct from 'application/pdf'
         or coalesce(v_attachments #>> '{0,path}','') !~ '^(live|test)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Z0-9._-]{1,120}[.]pdf$'
         or coalesce(v_attachments #>> '{0,filename}','') !~* '^[A-Z0-9._-]{1,120}[.]pdf$' then
        raise exception 'Subscription receipt attachment must be a scoped private tax invoice PDF' using errcode = '22023';
      end if;
    end if;
  end if;

  insert into public.studioflow_transactional_email_outbox(
    event_key, kind, recipient_email, email_payload, booking_id, payment_id
  ) values (
    btrim(p_event_key), p_kind, lower(btrim(p_recipient_email)),
    p_email_payload, p_booking_id, p_payment_id
  ) on conflict (event_key) do nothing;

  update public.studioflow_transactional_email_outbox
     set status = 'sending', attempts = attempts + 1, retryable = false,
         next_attempt_at = null, last_error_code = null, updated_at = now()
   where event_key = btrim(p_event_key)
     and (
       (kind = 'subscription_payment_success' and attempts < 12 and created_at > now() - interval '23 hours')
       or (kind <> 'subscription_payment_success' and attempts < 5 and created_at > now() - interval '23 hours')
     )
     and (
       status = 'pending'
       or (status = 'failed' and retryable and next_attempt_at <= now())
       or (status = 'sending' and updated_at < now() - interval '2 minutes')
     )
  returning id into v_id;
  if v_id is not null then return jsonb_build_object('claimed', true, 'id', v_id); end if;

  select status, retryable into v_status, v_retryable
    from public.studioflow_transactional_email_outbox
   where event_key = btrim(p_event_key);
  return jsonb_build_object('claimed', false, 'duplicate', true, 'status', coalesce(v_status, 'unknown'), 'retryable', coalesce(v_retryable, false));
end;
$function$;

revoke all on function public.studioflow_email_claim(text,text,text,jsonb,uuid,text) from public, anon, authenticated;
grant execute on function public.studioflow_email_claim(text,text,text,jsonb,uuid,text) to service_role;

commit;
