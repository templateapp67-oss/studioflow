-- Add the live subscription success notification to the existing durable
-- transactional email outbox. A payment-based event key deduplicates
-- different webhook IDs and the browser verification callback.
begin;

alter table public.studioflow_transactional_email_outbox
  drop constraint if exists studioflow_transactional_email_outbox_kind_check;

alter table public.studioflow_transactional_email_outbox
  add constraint studioflow_transactional_email_outbox_kind_check
  check (kind in (
    'booking_confirmation',
    'booking_reminder',
    'payment_receipt',
    'subscription_payment_success'
  ));

create or replace function public.studioflow_email_claim(
  p_event_key text,
  p_kind text,
  p_recipient_email text,
  p_email_payload jsonb,
  p_booking_id uuid default null,
  p_payment_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_status text;
begin
  if p_event_key is null or length(btrim(p_event_key)) < 1 or length(p_event_key) > 200
     or p_kind is null
     or p_kind not in ('booking_confirmation', 'booking_reminder', 'payment_receipt', 'subscription_payment_success')
     or p_recipient_email is null
     or lower(btrim(p_recipient_email)) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+
    raise exception 'Invalid transactional email request' using errcode = '22023';
  end if;

  if p_kind = 'subscription_payment_success'
     and (
       p_payment_id is null
       or case
         when jsonb_typeof(p_email_payload->'attachments') = 'array'
           then jsonb_array_length(p_email_payload->'attachments') <> 1
         else true
       end
     ) then
    raise exception 'Subscription success email requires payment reference and invoice attachment'
      using errcode = '22023';
  end if;

  insert into public.studioflow_transactional_email_outbox(
    event_key, kind, recipient_email, email_payload, booking_id, payment_id
  ) values (
    btrim(p_event_key), p_kind, lower(btrim(p_recipient_email)),
    p_email_payload, p_booking_id, p_payment_id
  )
  on conflict (event_key) do nothing;

  update public.studioflow_transactional_email_outbox
     set status = 'sending',
         attempts = attempts + 1,
         retryable = false,
         next_attempt_at = null,
         last_error_code = null,
         updated_at = now()
   where event_key = btrim(p_event_key)
     and attempts < 5
     and (
       status = 'pending'
       or (status = 'failed' and retryable and next_attempt_at <= now())
       or (
         status = 'sending'
         and updated_at < now() - interval '2 minutes'
         and created_at > now() - interval '23 hours'
       )
     )
  returning id into v_id;

  if v_id is not null then
    return jsonb_build_object('claimed', true, 'id', v_id);
  end if;

  select status into v_status
    from public.studioflow_transactional_email_outbox
   where event_key = btrim(p_event_key);

  return jsonb_build_object(
    'claimed', false,
    'duplicate', true,
    'status', coalesce(v_status, 'unknown')
  );
end;
$$;

-- Include the immutable term and versioned entitlements in the verified
-- payment context used by the server-side success-email template.
create or replace function studioflow_commercial.get_subscription_payment_context(
  p_provider_payment_id text
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_result jsonb;
begin
  if p_provider_payment_id is null or p_provider_payment_id !~ '^pay_[A-Za-z0-9]+$' then
    raise exception 'INVALID_PAYMENT_REFERENCE';
  end if;

  select jsonb_build_object(
    'payment_event_id', e.id,
    'owner_id', e.owner_id,
    'workspace_term_id', e.workspace_term_id,
    'provider_reference', e.provider_reference,
    'amount_paise', e.amount_paise,
    'currency', e.currency,
    'verified_at', e.verified_at,
    'plan_key', p.plan_key,
    'billing_period', p.billing_period,
    'plan_version', p.version,
    'starts_at', t.starts_at,
    'ends_at', t.ends_at,
    'term_duration_days', greatest(1, ceil(extract(epoch from (t.ends_at - t.starts_at)) / 86400)::integer),
    'entitlements', p.entitlements,
    'billing_profile', to_jsonb(b) - 'owner_id'
  ) into v_result
  from studioflow_commercial.subscription_payment_events e
  join studioflow_commercial.workspace_terms t
    on t.id = e.workspace_term_id and t.owner_id = e.owner_id
  join studioflow_commercial.plan_versions p on p.id = t.plan_version_id
  left join studioflow_commercial.billing_profiles b on b.owner_id = e.owner_id
  where e.provider = 'razorpay'
    and e.provider_reference = p_provider_payment_id
    and e.entry_kind = 'capture'
  limit 1;

  return v_result;
end;
$function$;

create or replace function public.get_subscription_payment_context(p_provider_payment_id text)
returns jsonb
language sql
set search_path = ''
as $function$
  select studioflow_commercial.get_subscription_payment_context(p_provider_payment_id)
$function$;

commit;

     or p_email_payload is null
     or jsonb_typeof(p_email_payload) <> 'object'
     or coalesce(length(p_email_payload->>'subject'), 0) < 1
     or coalesce(length(p_email_payload->>'html'), 0) < 1
     or coalesce(length(p_email_payload->>'text'), 0) < 1 then
    raise exception 'Invalid transactional email request' using errcode = '22023';
  end if;

  if p_kind = 'subscription_payment_success'
     and (
       p_payment_id is null
       or case
         when jsonb_typeof(p_email_payload->'attachments') = 'array'
           then jsonb_array_length(p_email_payload->'attachments') <> 1
         else true
       end
     ) then
    raise exception 'Subscription success email requires payment reference and invoice attachment'
      using errcode = '22023';
  end if;

  insert into public.studioflow_transactional_email_outbox(
    event_key, kind, recipient_email, email_payload, booking_id, payment_id
  ) values (
    btrim(p_event_key), p_kind, lower(btrim(p_recipient_email)),
    p_email_payload, p_booking_id, p_payment_id
  )
  on conflict (event_key) do nothing;

  update public.studioflow_transactional_email_outbox
     set status = 'sending',
         attempts = attempts + 1,
         retryable = false,
         next_attempt_at = null,
         last_error_code = null,
         updated_at = now()
   where event_key = btrim(p_event_key)
     and attempts < 5
     and (
       status = 'pending'
       or (status = 'failed' and retryable and next_attempt_at <= now())
       or (
         status = 'sending'
         and updated_at < now() - interval '2 minutes'
         and created_at > now() - interval '23 hours'
       )
     )
  returning id into v_id;

  if v_id is not null then
    return jsonb_build_object('claimed', true, 'id', v_id);
  end if;

  select status into v_status
    from public.studioflow_transactional_email_outbox
   where event_key = btrim(p_event_key);

  return jsonb_build_object(
    'claimed', false,
    'duplicate', true,
    'status', coalesce(v_status, 'unknown')
  );
end;
$$;

-- Include the immutable term and versioned entitlements in the verified
-- payment context used by the server-side success-email template.
create or replace function studioflow_commercial.get_subscription_payment_context(
  p_provider_payment_id text
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_result jsonb;
begin
  if p_provider_payment_id is null or p_provider_payment_id !~ '^pay_[A-Za-z0-9]+$' then
    raise exception 'INVALID_PAYMENT_REFERENCE';
  end if;

  select jsonb_build_object(
    'payment_event_id', e.id,
    'owner_id', e.owner_id,
    'workspace_term_id', e.workspace_term_id,
    'provider_reference', e.provider_reference,
    'amount_paise', e.amount_paise,
    'currency', e.currency,
    'verified_at', e.verified_at,
    'plan_key', p.plan_key,
    'billing_period', p.billing_period,
    'plan_version', p.version,
    'starts_at', t.starts_at,
    'ends_at', t.ends_at,
    'term_duration_days', greatest(1, ceil(extract(epoch from (t.ends_at - t.starts_at)) / 86400)::integer),
    'entitlements', p.entitlements,
    'billing_profile', to_jsonb(b) - 'owner_id'
  ) into v_result
  from studioflow_commercial.subscription_payment_events e
  join studioflow_commercial.workspace_terms t
    on t.id = e.workspace_term_id and t.owner_id = e.owner_id
  join studioflow_commercial.plan_versions p on p.id = t.plan_version_id
  left join studioflow_commercial.billing_profiles b on b.owner_id = e.owner_id
  where e.provider = 'razorpay'
    and e.provider_reference = p_provider_payment_id
    and e.entry_kind = 'capture'
  limit 1;

  return v_result;
end;
$function$;

create or replace function public.get_subscription_payment_context(p_provider_payment_id text)
returns jsonb
language sql
set search_path = ''
as $function$
  select studioflow_commercial.get_subscription_payment_context(p_provider_payment_id)
$function$;

commit;
