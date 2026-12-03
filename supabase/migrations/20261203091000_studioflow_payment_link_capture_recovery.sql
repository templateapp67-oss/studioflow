-- Make Payment Link reconciliation use the link-specific settlement path and
-- honor captures Razorpay finalized inside the reservation hold even when the
-- webhook is discovered after the hold deadline.
--
-- Generic settlement requires orders/{id}/payments, which is not authoritative
-- for Payment Links (their order_id may be a synthetic local key). The
-- private link settlement already validates the WhatsApp booking, locks the
-- order/link and booking, and is idempotent for the same captured payment.
-- This wrapper passes the provider capture timestamp so an on-time payment
-- whose webhook was lost does not become a refund merely because discovery
-- ran late. Late/expired/conflicting captures keep the existing refund marker.

begin;

create or replace function studioflow_private.settle_payment_link_capture(
  p_booking uuid,
  p_payment_link text,
  p_payment text,
  p_amount bigint,
  p_captured_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  o public.studioflow_payment_orders;
  b public.studioflow_bookings;
  v_conflict boolean := false;
begin
  if coalesce(p_payment, '') = '' or coalesce(p_payment_link, '') = '' then
    raise exception 'Verified payment and payment link references are required';
  end if;

  select * into o
  from public.studioflow_payment_orders
  where booking_id = p_booking and payment_link_id = p_payment_link
  for update;

  if o.booking_id is null or o.amount_paise <> p_amount then
    raise exception 'Payment does not match the salon booking or required deposit';
  end if;

  select * into b from public.studioflow_bookings where id = p_booking for update;
  if b.id is null or b.booking_source <> 'whatsapp' then
    raise exception 'WhatsApp booking was not found';
  end if;

  if o.status = 'captured' then
    if o.payment_id <> p_payment then
      raise exception 'This payment link was already settled with another payment';
    end if;
    return b.payload;
  end if;
  if o.status in ('refunded', 'refund_failed') then
    raise exception 'This WhatsApp payment has already entered the refund process';
  end if;
  if o.status in ('refund_required', 'refunding') and o.payment_id is distinct from p_payment then
    raise exception 'This payment link has already entered the refund process';
  end if;
  -- Same-payment retries must not resurrect an in-flight refund as captured.
  -- The link is nevertheless known paid, so record that accurate link state
  -- without touching the refund lifecycle.
  if o.status in ('refund_required', 'refunding') then
    update public.studioflow_payment_orders
       set payment_link_status = 'paid'
     where booking_id = b.id and payment_link_id = p_payment_link;
    return jsonb_build_object(
      'refund_required', true, 'id', b.id,
      'payment_link_id', p_payment_link, 'refund_status', o.status
    );
  end if;

  perform pg_advisory_xact_lock(hashtextextended(b.owner_id::text || b.stylist_id, 0));
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Payment settlement requires READ COMMITTED isolation' using errcode = '25001';
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('studioflow-cross-ledger:' || b.owner_id::text, 0));
  if to_regprocedure('studioflow_private.normalized_owner_conflict(uuid,timestamp with time zone,timestamp with time zone,uuid)') is not null then
    execute 'select studioflow_private.normalized_owner_conflict($1,$2,$3,null)'
      into v_conflict using b.owner_id, b.starts_at, b.ends_at;
  end if;

  -- A provider capture timestamp inside the hold is authoritative even when
  -- reconciliation discovers it after expiry. If the provider did not supply
  -- a trustworthy timestamp, fall back to the current on-time rule. The
  -- post-lock clock_timestamp() check prevents a transaction that waited past
  -- expiry from incorrectly confirming the booking.
  if b.status <> 'pending'
     or b.hold_expires_at is null
     or (p_captured_at is null and b.hold_expires_at <= clock_timestamp())
     or (p_captured_at is not null and b.hold_expires_at <= p_captured_at)
     or v_conflict
     or exists (
       select 1 from public.studioflow_bookings other
       where other.id <> b.id
         and other.owner_id = b.owner_id
         and other.stylist_id = b.stylist_id
         and other.status in ('pending', 'confirmed')
         and (other.status = 'confirmed' or other.hold_expires_at is null or other.hold_expires_at > now())
         and other.starts_at < b.ends_at and other.ends_at > b.starts_at
     ) then
    update public.studioflow_payment_orders
      set status = 'refund_required', payment_id = p_payment, verified_at = now(),
          payment_link_status = 'paid', refund_status = 'required'
      where booking_id = b.id;
    return jsonb_build_object('refund_required', true, 'id', b.id, 'payment_link_id', p_payment_link);
  end if;

  update public.studioflow_payment_orders
    set status = 'captured', payment_id = p_payment, verified_at = now(),
        payment_link_status = 'paid', refund_status = null, refund_error = null
    where booking_id = b.id;

  update public.studioflow_bookings
    set status = 'confirmed',
        hold_expires_at = null,
        payload = payload || jsonb_build_object(
          'status', 'confirmed',
          'paymentStatus', 'paid_deposit',
          'amountPaid', p_amount / 100.0,
          'paymentId', p_payment,
          'paymentLinkId', p_payment_link
        )
    where id = b.id
    returning payload into b.payload;

  return b.payload;
end;
$function$;

create or replace function public.studioflow_settle_payment_link_capture(
  p_booking uuid,
  p_payment_link text,
  p_payment text,
  p_amount bigint,
  p_captured_at timestamptz
)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select studioflow_private.settle_payment_link_capture(
    p_booking, p_payment_link, p_payment, p_amount, p_captured_at
  );
$$;

revoke all on function studioflow_private.settle_payment_link_capture(uuid,text,text,bigint,timestamptz)
  from public, anon, authenticated;
revoke all on function public.studioflow_settle_payment_link_capture(uuid,text,text,bigint,timestamptz)
  from public, anon, authenticated;
grant execute on function studioflow_private.settle_payment_link_capture(uuid,text,text,bigint,timestamptz)
  to service_role;
grant execute on function public.studioflow_settle_payment_link_capture(uuid,text,text,bigint,timestamptz)
  to service_role;

comment on function public.studioflow_settle_payment_link_capture(uuid,text,text,bigint,timestamptz) is
  'Service-only Payment Link settlement with provider capture time for late webhook recovery.';

commit;