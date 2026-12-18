begin;

-- Reuse the existing transactional email outbox and worker. Emit at most one
-- alert of each class per mode/hour; never include provider/customer payloads.
create or replace function public.queue_subscription_operational_alert(
  p_alert_type text,
  p_test boolean,
  p_recipient text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_mode text := case when p_test then 'test' else 'live' end;
  v_key text;
  v_message text;
begin
  if p_alert_type not in ('invalid_webhook_signature', 'paid_but_not_active') then
    raise exception 'INVALID_SUBSCRIPTION_ALERT_TYPE';
  end if;
  if p_recipient is null or length(p_recipient) > 254
    or p_recipient !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  then
    raise exception 'INVALID_SUBSCRIPTION_ALERT_RECIPIENT';
  end if;

  v_key := 'subscription-operational/' || p_alert_type || '/' || v_mode || '/' ||
    to_char(date_trunc('hour', now() at time zone 'UTC'), 'YYYYMMDDHH24');
  v_message := case p_alert_type
    when 'invalid_webhook_signature' then
      'Razorpay webhook signature validation failed. Review sanitized Edge Function logs and provider configuration.'
    else
      'A captured subscription payment could not be reconciled to an active entitlement. Review the durable webhook queue and billing ledger.'
  end;

  insert into public.studioflow_transactional_email_outbox
    (event_key, kind, recipient_email, email_payload, status, retryable, next_attempt_at)
  values
    (v_key, 'subscription_webhook_alert', lower(p_recipient),
     jsonb_build_object(
       'subject', 'NEXORA subscription operational alert',
       'text', v_message,
       'html', '<p>' || v_message || '</p>'
     ), 'failed', true, now())
  on conflict (event_key) do nothing;
  return found;
end
$function$;

revoke all on function public.queue_subscription_operational_alert(text,boolean,text)
  from public, anon, authenticated, service_role;
grant execute on function public.queue_subscription_operational_alert(text,boolean,text)
  to service_role;

commit;
