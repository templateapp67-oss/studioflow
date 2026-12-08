-- Phase 05 — automatic branded booking confirmation email.
--
-- 1) The receipts queue can now record WHY a customer delivery was skipped
--    (missing/invalid contact, guest placeholder, suppressed recipient,
--    test-mode allowlist miss) instead of retrying until review.
-- 2) Confirmed bookings that did not go through web checkout (owner dashboard,
--    android app, walk-ins) enqueue their customer confirmation the same way
--    complete_web_checkout already does for online/venue checkout. Web rows are
--    excluded here: their receipts are inserted by the existing BEFORE UPDATE
--    trigger, and the (booking_id, channel) primary key keeps both paths
--    idempotent. Admin and WhatsApp channels stay web-checkout only; non-web
--    admin/whatsapp coverage ships separately.
--
-- Safety contract (this file is re-runnable and side-effect bounded):
--   * Every statement is idempotent: ADD COLUMN IF NOT EXISTS, DROP CONSTRAINT
--     IF EXISTS before ADD CONSTRAINT, CREATE OR REPLACE FUNCTION, DROP TRIGGER
--     IF EXISTS before CREATE TRIGGER, and ON CONFLICT DO NOTHING on the queue
--     insert. Applying it twice is a no-op.
--   * The trigger is AFTER and conditional (confirmed transition only): it
--     never raises, never mutates the booking row, and its enqueue body is
--     wrapped so a queue failure logs a WARNING instead of aborting the
--     booking INSERT/UPDATE that fired it. A salon booking must never fail
--     because an email queue row could not be written.
--   * The enqueue function is SECURITY DEFINER with an empty search_path and
--     is revoked from public/anon/authenticated — matching the receipts table
--     and claim RPC, which are service_role only. Nothing here grants a new
--     capability to browser roles; booking RLS is unchanged.
--   * No auth/OTP objects are touched.
--
-- The worker drains this queue from the existing studioflow-payment-worker
-- cron and renders the Phase 05 template through the transactional email
-- outbox (event key booking-confirmation:<booking uuid>), which deduplicates
-- against the browser-triggered send in studioflow-booking-emails.

alter table public.studioflow_booking_receipts
  add column if not exists skip_reason text;

alter table public.studioflow_booking_receipts
  drop constraint if exists studioflow_booking_receipts_status_check;
alter table public.studioflow_booking_receipts
  add constraint studioflow_booking_receipts_status_check
  check (status in ('pending', 'sending', 'accepted', 'review', 'skipped'));

create or replace function studioflow_private.enqueue_booking_confirmation_receipt()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from 'confirmed' then
    return null;
  end if;
  -- A re-confirm of an already confirmed booking (reschedules keep the status)
  -- must not enqueue a second confirmation.
  if tg_op = 'UPDATE' and old.status = 'confirmed' then
    return null;
  end if;
  -- Online/venue checkout rows are enqueued by studioflow_complete_web_checkout.
  if new.web_checkout_method is not null then
    return null;
  end if;
  -- Isolated demo bookings never email a real recipient.
  if coalesce(new.payload ->> 'demo', 'false') = 'true' then
    return null;
  end if;

  begin
    insert into public.studioflow_booking_receipts (booking_id, channel, details)
    values (
      new.id,
      'customer_email',
      jsonb_build_object(
        'method',
          case when coalesce(new.payload ->> 'paymentStatus', 'pay_at_salon') = 'pay_at_salon'
               then 'venue' else 'online' end,
        'email', new.payload ->> 'clientEmail',
        'phone', coalesce(new.payload ->> 'clientPhone', ''),
        'service', coalesce(new.payload ->> 'serviceName', ''),
        'date', coalesce(new.payload ->> 'date',
                          to_char(new.starts_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD')),
        'time', coalesce(new.payload ->> 'time',
                          to_char(new.starts_at at time zone 'Asia/Kolkata', 'HH24:MI')),
        'paid', coalesce(new.payload -> 'amountPaid', '0'::jsonb),
        'total', coalesce(new.payload -> 'servicePrice', '0'::jsonb),
        'paymentStatus', coalesce(new.payload ->> 'paymentStatus', 'pay_at_salon'),
        'transaction', new.payload ->> 'paymentId'
      )
    )
    on conflict (booking_id, channel) do nothing;
  exception when others then
    -- Never fail a booking write over an email queue row; the positive
    -- assertions in scripts/verify-booking-confirmation-email.mjs still catch
    -- a broken enqueue in CI.
    raise warning 'booking confirmation enqueue failed for booking %: %', new.id, sqlerrm;
  end;
  return null;
end;
$$;

drop trigger if exists studioflow_enqueue_booking_confirmation_receipt on public.studioflow_bookings;
create trigger studioflow_enqueue_booking_confirmation_receipt
  after insert or update of status on public.studioflow_bookings
  for each row execute function studioflow_private.enqueue_booking_confirmation_receipt();

-- Queue internals stay service_role only (the receipts table and the claim
-- RPC are already revoked from public/anon/authenticated in 20261127143000);
-- the trigger function itself must not be executable by browser roles either.
revoke all on function studioflow_private.enqueue_booking_confirmation_receipt()
  from public, anon, authenticated;

-- Repair the only intentionally non-fatal enqueue failure mode. The trigger
-- must not make a salon booking fail if the receipt table is temporarily
-- unavailable; the scheduled receipt worker therefore reconciles recent
-- confirmed non-web bookings before claiming pending receipts.
create or replace function public.studioflow_reconcile_booking_confirmation_receipts(p_limit integer default 100)
returns integer
language plpgsql
security definer
set search_path = ''
as $reconcile$
declare
  inserted_count integer := 0;
  batch_limit integer := greatest(1, least(coalesce(p_limit, 100), 500));
begin
  with candidates as (
    select b.id, b.payload, b.starts_at
      from public.studioflow_bookings b
     where b.status = 'confirmed'
       and b.web_checkout_method is null
       and coalesce(b.payload ->> 'demo', 'false') <> 'true'
       and b.created_at >= now() - interval '23 hours'
       and not exists (
         select 1
           from public.studioflow_booking_receipts r
          where r.booking_id = b.id
            and r.channel = 'customer_email'
       )
     order by b.created_at asc
     limit batch_limit
  )
  insert into public.studioflow_booking_receipts (booking_id, channel, details)
  select
    c.id,
    'customer_email',
    jsonb_build_object(
      'method',
        case when coalesce(c.payload ->> 'paymentStatus', 'pay_at_salon') = 'pay_at_salon'
             then 'venue' else 'online' end,
      'email', c.payload ->> 'clientEmail',
      'phone', coalesce(c.payload ->> 'clientPhone', ''),
      'service', coalesce(c.payload ->> 'serviceName', ''),
      'date', coalesce(c.payload ->> 'date',
                        to_char(c.starts_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD')),
      'time', coalesce(c.payload ->> 'time',
                        to_char(c.starts_at at time zone 'Asia/Kolkata', 'HH24:MI')),
      'paid', coalesce(c.payload -> 'amountPaid', '0'::jsonb),
      'total', coalesce(c.payload -> 'servicePrice', '0'::jsonb),
      'paymentStatus', coalesce(c.payload ->> 'paymentStatus', 'pay_at_salon'),
      'transaction', c.payload ->> 'paymentId'
    )
  from candidates c
  on conflict (booking_id, channel) do nothing;

  get diagnostics inserted_count = row_count;
  return inserted_count;
end;
$reconcile$;

revoke all on function public.studioflow_reconcile_booking_confirmation_receipts(integer)
  from public, anon, authenticated;
grant execute on function public.studioflow_reconcile_booking_confirmation_receipts(integer)
  to service_role;
