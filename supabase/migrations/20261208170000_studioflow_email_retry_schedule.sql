-- Phase 05 rollout completion — email-retry schedule + enqueue hardening.
--
-- 1) Declarative five-minute schedule for studioflow-email-retry, following
--    the studioflow-payment-worker pattern (20261129120000): a SECURITY
--    DEFINER dispatch function reads the worker token from Vault and posts
--    to the Edge Function; pg_cron ticks it every five minutes. The dispatch
--    is a NO-OP until a Vault secret named 'studioflow_email_retry_worker'
--    exists, so applying this migration never posts unauthenticated
--    requests and never embeds a secret value in SQL. Owner activation:
--    store the same value as the Edge Function secret
--    EMAIL_RETRY_WORKER_TOKEN in Vault under that name (Supabase Dashboard
--    -> Vault; never in chat, SQL, or this repository), then the next tick
--    starts draining. cron.schedule is replaced (unschedule first) so
--    re-applying never creates duplicate jobs.
--
-- 2) Harden studioflow_private.enqueue_non_web_booking_receipts() (from
--    20261208160000) without changing its routing:
--      * payload.amountPaid is cast only when it matches a plain numeric
--        pattern. Previously a non-numeric amountPaid (e.g. a formatted
--        currency string) reached an unguarded ::numeric cast whenever the
--        paid_amount column was null, aborting the booking INSERT/UPDATE
--        that fired the trigger.
--      * The receipt inserts are wrapped so a queue failure logs a WARNING
--        instead of aborting the booking write — restoring the never-fail-
--        a-booking contract of 20261208040000. The scheduled receipt
--        worker's reconciliation RPC repairs a missed enqueue.
--    Every statement is idempotent (CREATE OR REPLACE FUNCTION, guarded
--    unschedule + schedule), so applying twice is a no-op. No booking,
--    payment, auth/OTP, or receipt rows are mutated by this migration.

begin;

create or replace function studioflow_private.dispatch_email_retry()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  token text;
  request_id bigint;
begin
  select v.decrypted_secret into token
    from vault.decrypted_secrets v
   where v.name = 'studioflow_email_retry_worker';
  if token is null then
    return null; -- not provisioned yet; never post without the worker token
  end if;
  select net.http_post(
    url := 'https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/studioflow-email-retry',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-email-worker-token', token),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  ) into request_id;
  return request_id;
end $$;

revoke all on function studioflow_private.dispatch_email_retry()
  from public, anon, authenticated;
grant execute on function studioflow_private.dispatch_email_retry()
  to service_role;

-- Idempotent (re)schedule: exactly one five-minute email-retry job.
do $$
begin
  perform cron.unschedule('studioflow-email-retry');
exception when others then
  null; -- job did not exist yet
end $$;
select cron.schedule('studioflow-email-retry', '*/5 * * * *',
  'select studioflow_private.dispatch_email_retry()');

create or replace function studioflow_private.enqueue_non_web_booking_receipts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_email text;
  v_phone text;
  v_total numeric(10,2);
  v_paid numeric(10,2);
  v_remaining numeric(10,2);
  v_method text;
  v_details jsonb;
begin
  if new.status is distinct from 'confirmed'
     or coalesce(new.payload->>'demo', 'false') = 'true'
     or new.web_checkout_method is not null then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = 'confirmed' then
    return new;
  end if;

  v_email := nullif(lower(btrim(coalesce(new.payload->>'clientEmail', ''))), '');
  if v_email is null and new.customer_id is not null then
    select nullif(lower(btrim(u.email)), '')
      into v_email
      from auth.users u
     where u.id = new.customer_id;
  end if;
  if v_email is not null and (
    length(v_email) > 254
    or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  ) then
    v_email := null;
  end if;

  v_phone := regexp_replace(coalesce(new.payload->>'clientPhone', ''), '[^0-9]', '', 'g');
  if v_phone ~ '^[6-9][0-9]{9}$' then
    v_phone := '91' || v_phone;
  elsif v_phone !~ '^91[6-9][0-9]{9}$' then
    v_phone := null;
  end if;

  v_total := greatest(0, coalesce(new.total_amount, 0));
  if v_total = 0 and coalesce(new.payload->>'servicePrice', '') ~ '^[0-9]+(\.[0-9]+)?$' then
    v_total := greatest(0, (new.payload->>'servicePrice')::numeric);
  end if;
  v_paid := greatest(0, coalesce(
    new.paid_amount,
    case when coalesce(new.payload->>'amountPaid', '') ~ '^[0-9]+(\.[0-9]+)?$'
         then (new.payload->>'amountPaid')::numeric end,
    0));
  v_remaining := greatest(0, coalesce(new.remaining_amount, v_total - v_paid));
  v_method := case
    when new.web_checkout_method = 'venue'
      or new.payment_status = 'pay_at_salon'
      or new.payload->>'paymentStatus' = 'pay_at_salon'
      or (v_paid = 0 and v_total > 0)
    then 'venue'
    else 'online'
  end;

  v_details := jsonb_build_object(
    'method', v_method,
    'email', v_email,
    'phone', v_phone,
    'service', coalesce(new.payload->>'serviceName', 'Salon service'),
    'date', new.payload->>'date',
    'time', new.payload->>'time',
    'paid', v_paid,
    'advancePaid', greatest(0, coalesce(new.advance_paid, 0)),
    'total', v_total,
    'remainingBalance', v_remaining,
    'paymentStatus', coalesce(new.payload->>'paymentStatus', new.payment_status),
    'transaction', new.payload->>'paymentId'
  );

  begin
    if v_email is not null then
      insert into public.studioflow_booking_receipts(booking_id, channel, details)
      values (new.id, 'customer_email', v_details)
      on conflict (booking_id, channel) do nothing;
    end if;

    -- This is the existing platform/admin alert address configured in the
    -- receipt worker. Tenant owner push alerts remain on the separate push queue.
    insert into public.studioflow_booking_receipts(booking_id, channel, details)
    values (new.id, 'admin_email', v_details)
    on conflict (booking_id, channel) do nothing;

    -- WhatsApp is strictly opt-in. The same persisted consent is used by web,
    -- QR and legacy checkout; merely having a phone number is not consent.
    if coalesce(new.web_receipt_whatsapp, false) and v_phone is not null then
      insert into public.studioflow_booking_receipts(booking_id, channel, details)
      values (new.id, 'whatsapp', v_details)
      on conflict (booking_id, channel) do nothing;
    end if;
  exception when others then
    -- Never fail a booking write over an email queue row; the scheduled
    -- receipt worker reconciles recent confirmed bookings before claiming.
    raise warning 'non-web booking receipt enqueue failed for booking %: %', new.id, sqlerrm;
  end;

  return new;
end;
$function$;

revoke all on function studioflow_private.enqueue_non_web_booking_receipts()
  from public, anon, authenticated;
grant execute on function studioflow_private.enqueue_non_web_booking_receipts()
  to service_role;

commit;
