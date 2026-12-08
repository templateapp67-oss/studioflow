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
--    worker's reconciliation RPC repairs a missed enqueue.
--
-- 3) Drop the superseded 20261208040000 enqueue trigger
--    (studioflow_enqueue_booking_confirmation_receipt). Both triggers
--    currently fire on confirmed non-web bookings; PostgreSQL fires them
--    in name order, so the older trigger's customer_email row (payload-only
--    details) always won the (booking_id, channel) primary key and the
--    coverage trigger's richer row (auth-fallback email, column totals)
--    was discarded. The coverage trigger (20261208160000, hardened above)
--    becomes the single authoritative enqueue path for customer_email,
--    admin_email and opted-in WhatsApp. The 20261208040000 reconciliation
--    RPC is retained unchanged and still backfills a customer_email row
--    for any recent confirmed non-web booking the trigger missed
--    (including bookings with no resolvable address, which the worker then
--    records as skipped/missing_or_invalid_recipient).
--
-- 4) Harmonize studioflow_email_mark_failed() with the documented policy:
--    subscription_payment_success keeps 12 attempts / 23 hours, all other
--    kinds keep 5 attempts / 20 hours. The 20261204152000 definition used
--    23 hours for non-subscription kinds in mark_failed while
--    studioflow_email_claim_due (the retry drain) only claims rows up to
--    20 hours, stranding 20-23h rows as retryable-but-unclaimed. This
--    recreates the function identical except the non-subscription horizon.
--
--    Every statement is idempotent (CREATE OR REPLACE FUNCTION,
--    DROP TRIGGER IF EXISTS, guarded unschedule + schedule), so applying
--    twice is a no-op. No booking, payment, auth/OTP, or receipt rows are
--    mutated by this migration (the trigger drop affects future writes
--    only; existing receipt rows are untouched).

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

-- Single authoritative enqueue trigger (see header item 3). The older
-- trigger function and the reconciliation RPC from 20261208040000 remain;
-- only the duplicate trigger is dropped.
drop trigger if exists studioflow_enqueue_booking_confirmation_receipt
  on public.studioflow_bookings;

-- Identical to the 20261204152000 definition except the non-subscription
-- retry horizon is 20 hours (was 23), matching studioflow_email_claim_due
-- and the documented 5-attempt / 20-hour booking-kind policy.
create or replace function public.studioflow_email_mark_failed(
  p_event_key text,p_error_code text,p_retryable boolean
) returns boolean
language plpgsql security definer set search_path=''
as $function$
begin
  update public.studioflow_transactional_email_outbox
     set status='failed',
         retryable=coalesce(p_retryable,false) and (
           (kind='subscription_payment_success' and attempts<12
            and created_at>now()-interval '23 hours')
           or (kind<>'subscription_payment_success' and attempts<5
            and created_at>now()-interval '20 hours')
         ),
         next_attempt_at=case
           when coalesce(p_retryable,false) and kind='subscription_payment_success'
             and attempts<12 and created_at>now()-interval '23 hours'
           then now()+make_interval(secs=>least(21600,(60*power(2,greatest(attempts-1,0)))::integer))
           when coalesce(p_retryable,false) and kind<>'subscription_payment_success'
             and attempts<5 and created_at>now()-interval '20 hours'
           then now()+make_interval(secs=>least(3600,(60*power(2,greatest(attempts-1,0)))::integer))
           else null end,
         last_error_code=left(coalesce(nullif(p_error_code,''),'send_failed'),80),
         updated_at=now()
   where event_key=btrim(p_event_key) and status='sending';
  return found;
end;
$function$;

revoke all on function public.studioflow_email_mark_failed(text,text,boolean)
  from public, anon, authenticated;
grant execute on function public.studioflow_email_mark_failed(text,text,boolean)
  to service_role;

commit;
