-- Allow verified-mobile customer bookings to omit receipt email.
-- Preserve the existing SECURITY DEFINER function, ownership checks, slot/payment
-- validation, and execute grants. CREATE OR REPLACE retains existing privileges.

create or replace function public.studioflow_prepare_web_checkout(
  p_booking uuid,
  p_customer uuid,
  p_email text,
  p_method text,
  p_whatsapp boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.studioflow_bookings;
  phone text;
  v_total numeric(10, 2);
  v_zero_coupon boolean;
  v_confirm_now boolean;
begin
  select * into b from public.studioflow_bookings where id = p_booking and customer_id = p_customer for update;
  if b.id is null then raise exception 'Booking not found'; end if;
  if b.web_checkout_method is not null then
    if b.web_checkout_method is distinct from p_method then raise exception 'Payment method is locked for this booking'; end if;
    if b.payload->>'clientEmail' is distinct from nullif(lower(trim(p_email)), '') then raise exception 'Receipt email is locked for this booking'; end if;
    if b.status = 'confirmed' then return b.payload; end if;
  end if;
  if b.status <> 'pending' or b.hold_expires_at is null or b.hold_expires_at <= now() then
    raise exception 'Slot reservation expired';
  end if;
  if b.web_checkout_method is not null then return b.payload; end if;
  if p_method is null or p_method not in ('online', 'venue')
     or (nullif(trim(coalesce(p_email, '')), '') is not null
       and (length(trim(p_email)) > 254
         or trim(p_email) !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')) then
    raise exception 'Enter a valid payment method and, when supplied, a valid receipt email';
  end if;
  phone := regexp_replace(coalesce(b.payload->>'clientPhone', ''), '[^0-9]', '', 'g');
  if phone !~ '^(91)?[6-9][0-9]{9}$' or length(trim(coalesce(b.payload->>'clientName', ''))) < 2 then
    raise exception 'Enter a valid customer name and Indian WhatsApp number';
  end if;
  if exists (select 1 from public.studioflow_payment_orders where booking_id = b.id) then
    raise exception 'Payment has already started for this booking';
  end if;

  v_total := case
    when coalesce(b.payload->>'servicePrice', '') ~ '^[0-9]+(\.[0-9]+)?$'
      then greatest(0::numeric, round((b.payload->>'servicePrice')::numeric, 2))
    else 0::numeric
  end;
  v_zero_coupon := v_total = 0 and (
    (coalesce(b.payload->>'discountAmount', '') ~ '^[0-9]+(\.[0-9]+)?$' and (b.payload->>'discountAmount')::numeric > 0)
    or (pg_catalog.jsonb_typeof(b.payload) = 'object' and b.payload ? 'coupon')
  );
  v_confirm_now := (p_method = 'venue') or v_zero_coupon;

  if v_confirm_now then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(b.owner_id::text || b.stylist_id, 0));
    if exists (
      select 1 from public.studioflow_bookings o
       where o.id <> b.id and o.owner_id = b.owner_id and o.stylist_id = b.stylist_id
         and o.status in ('pending', 'confirmed')
         and (o.status = 'confirmed' or o.hold_expires_at is null or o.hold_expires_at > now())
         and o.starts_at < b.ends_at and o.ends_at > b.starts_at
    ) then
      raise exception 'The selected slot is no longer available';
    end if;
  end if;

  update public.studioflow_bookings set
    web_checkout_method = p_method,
    web_receipt_whatsapp = coalesce(p_whatsapp, false),
    status = case when v_confirm_now then 'confirmed' else b.status end,
    hold_expires_at = case when v_confirm_now then null else b.hold_expires_at end,
    payload = b.payload || jsonb_build_object(
      'clientPhone', '+91' || right(phone, 10),
      'status', case when v_confirm_now then 'confirmed' else b.status end
    ) || case
      when nullif(trim(coalesce(p_email, '')), '') is null then '{}'::jsonb
      else jsonb_build_object('clientEmail', lower(trim(p_email)))
    end
  where id = b.id returning payload into b.payload;

  return b.payload;
end $$;


comment on function public.studioflow_prepare_web_checkout(uuid, uuid, text, text, boolean)
is 'Prepares an owned web booking for Razorpay advance or pay-at-salon checkout. Receipt email is optional; customer name and verified Indian mobile remain required.';
