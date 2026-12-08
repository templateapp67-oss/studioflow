-- Complete the durable receipt coverage for non-web booking settlement paths.
-- This is additive: existing web checkout receipt trigger remains authoritative
-- for web online/venue bookings; this trigger covers QR, legacy checkout,
-- WhatsApp-originated and owner-managed bookings without creating duplicates.

begin;

alter table public.studioflow_booking_receipts
  add column if not exists last_attempt_at timestamptz,
  add column if not exists accepted_at timestamptz,
  add column if not exists last_error_code text;

-- Persist customer email and explicit WhatsApp receipt consent for legacy/QR
-- bookings. Never let a caller update a booking belonging to another account.
create or replace function public.studioflow_save_booking_receipt_preferences(
  p_booking uuid,
  p_email text default null,
  p_whatsapp boolean default false
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_customer uuid := (select auth.uid());
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  b public.studioflow_bookings;
begin
  if v_customer is null then
    raise exception 'Sign in is required' using errcode = '42501';
  end if;
  if v_email is not null and (
    length(v_email) > 254
    or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  ) then
    raise exception 'Enter a valid receipt email address' using errcode = '22023';
  end if;

  select * into b
    from public.studioflow_bookings
   where id = p_booking and customer_id = v_customer
   for update;

  if b.id is null then
    raise exception 'Booking not found for this account' using errcode = '42501';
  end if;
  -- Receipt preferences do not extend or reserve the appointment slot. Keep
  -- this writable while a late-captured QR payment is being reconciled after
  -- the hold expiry; the capture-time settlement RPC still decides payment validity.
  if b.status <> 'pending' then
    raise exception 'Receipt preferences can only be changed before confirmation' using errcode = '22023';
  end if;

  update public.studioflow_bookings
     set web_receipt_whatsapp = coalesce(p_whatsapp, false),
         payload = coalesce(b.payload, '{}'::jsonb)
           || case when v_email is null then '{}'::jsonb
                   else jsonb_build_object('clientEmail', v_email) end
   where id = b.id
   returning payload into b.payload;

  return b.payload;
end;
$function$;

revoke all on function public.studioflow_save_booking_receipt_preferences(uuid, text, boolean)
  from public, anon, authenticated;
grant execute on function public.studioflow_save_booking_receipt_preferences(uuid, text, boolean)
  to authenticated;

-- The older complete_web_checkout() trigger queues web-checkout receipts before
-- this AFTER trigger runs. Skip those rows and cover every other confirmed,
-- non-demo booking exactly once using the existing (booking_id, channel) key.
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
  v_paid := greatest(0, coalesce(new.paid_amount, nullif(new.payload->>'amountPaid', '')::numeric, 0));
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

  return new;
end;
$function$;

drop trigger if exists studioflow_enqueue_non_web_booking_receipts
  on public.studioflow_bookings;
create trigger studioflow_enqueue_non_web_booking_receipts
  after insert or update of status on public.studioflow_bookings
  for each row
  execute function studioflow_private.enqueue_non_web_booking_receipts();

revoke all on function studioflow_private.enqueue_non_web_booking_receipts()
  from public, anon, authenticated;
grant execute on function studioflow_private.enqueue_non_web_booking_receipts()
  to service_role;

-- Never resend an ambiguous WhatsApp request after the worker's lease expires:
-- Meta does not accept a client idempotency key. Mark it for human review.
-- Email rows remain safely reclaimable with the existing Resend idempotency key.
create or replace function public.studioflow_claim_booking_receipts(
  p_booking uuid default null
)
returns setof public.studioflow_booking_receipts
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update public.studioflow_booking_receipts
     set status = 'review',
         last_error_code = 'ambiguous_whatsapp_send_timeout',
         last_attempt_at = now()
   where channel = 'whatsapp'
     and status = 'sending'
     and next_attempt_at <= now()
     and attempts > 0;

  return query
  with candidates as (
    select booking_id, channel
      from public.studioflow_booking_receipts
     where next_attempt_at <= now()
       and attempts < 8
       and created_at > now() - interval '23 hours'
       and (p_booking is null or booking_id = p_booking)
       and (status = 'pending' or (status = 'sending' and channel <> 'whatsapp'))
     order by next_attempt_at, created_at
     limit 15
     for update skip locked
  )
  update public.studioflow_booking_receipts r
     set status = 'sending',
         attempts = r.attempts + 1,
         next_attempt_at = now() + interval '5 minutes',
         last_attempt_at = now(),
         last_error_code = null
    from candidates c
   where r.booking_id = c.booking_id
     and r.channel = c.channel
  returning r.*;
end;
$function$;

revoke all on function public.studioflow_claim_booking_receipts(uuid)
  from public, anon, authenticated;
grant execute on function public.studioflow_claim_booking_receipts(uuid)
  to service_role;

commit;
