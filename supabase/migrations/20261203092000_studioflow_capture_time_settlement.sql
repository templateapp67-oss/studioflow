-- Honor provider-confirmed captures that were finalized inside the 15-minute
-- reservation hold but discovered (webhook retry, worker reconciliation, or
-- customer recheck) after the hold deadline.
--
-- The existing private settlement body is preserved exactly, including its
-- row locks, READ COMMITTED requirement, cross-ledger guard and refund marker.
-- The only new input is the provider capture timestamp:
--   * p_captured_at IS NULL  -> legacy behavior (hold must still be active now)
--   * p_captured_at provided -> the hold must have been active at capture time
-- This prevents an on-time UPI/QR/web capture from becoming a refund solely
-- because a webhook was lost or the browser was closed. A capture that really
-- happened after expiry still receives the refund marker.

begin;

create or replace function studioflow_private.settle_payment_at(
  p_order text,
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
  select * into o from public.studioflow_payment_orders where order_id = p_order for update;
  if o.order_id is null or o.amount_paise <> p_amount or coalesce(p_payment, '') = '' then
    raise exception 'Payment does not match reserved order';
  end if;
  select * into b from public.studioflow_bookings where id = o.booking_id for update;
  if o.status = 'captured' then
    if o.payment_id <> p_payment then
      raise exception 'Order already paid with another payment';
    end if;
    return b.payload;
  end if;
  -- A refund can be requested or already in flight between capture and a
  -- late/duplicate settlement. Preserve the refund lifecycle exactly as the
  -- original settlement does; never resurrect such an order as captured.
  -- A cancelled booking whose payment was discovered late still reaches the
  -- refund_required branch below because its order status is not refund-lifecycle.
  if o.status in ('refunded', 'refunding', 'refund_required', 'refund_failed') then
    return jsonb_build_object('refund_required', true, 'id', b.id, 'refund_status', o.status);
  end if;
  perform pg_advisory_xact_lock(hashtextextended(b.owner_id::text || b.stylist_id, 0));
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Payment settlement requires READ COMMITTED isolation' using errcode = '25001';
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('studioflow-cross-ledger:' || b.owner_id::text, 0));
  if to_regprocedure('studioflow_private.normalized_owner_conflict(uuid,timestamptz,timestamptz,uuid)') is not null then
    execute 'select studioflow_private.normalized_owner_conflict($1,$2,$3,null)'
      into v_conflict using b.owner_id, b.starts_at, b.ends_at;
  end if;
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
       set status = 'refund_required', payment_id = p_payment, verified_at = now()
     where booking_id = b.id;
    return jsonb_build_object('refund_required', true, 'id', b.id);
  end if;
  update public.studioflow_payment_orders
     set status = 'captured', payment_id = p_payment, verified_at = now()
   where booking_id = b.id;
  update public.studioflow_bookings
     set status = 'confirmed',
         hold_expires_at = null,
         payload = payload || jsonb_build_object(
           'status', 'confirmed',
           'paymentStatus', 'paid_deposit',
           'amountPaid', p_amount / 100.0,
           'paymentId', p_payment,
           'orderId', p_order
         )
   where id = b.id
   returning payload into b.payload;
  return b.payload;
end;
$function$;

-- The existing three-argument studioflow_private.settle_payment and public
-- wrapper are intentionally left untouched. Existing callers/tests keep the
-- exact legacy behavior; the timestamp-aware path is opt-in through the new
-- service-only RPC below.
create or replace function public.studioflow_settle_payment_capture(
  p_order text,
  p_payment text,
  p_amount bigint,
  p_captured_at timestamptz
)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select studioflow_private.settle_payment_at(p_order, p_payment, p_amount, p_captured_at);
$$;

revoke all on function studioflow_private.settle_payment_at(text,text,bigint,timestamptz)
  from public, anon, authenticated;
revoke all on function public.studioflow_settle_payment_capture(text,text,bigint,timestamptz)
  from public, anon, authenticated;
grant execute on function studioflow_private.settle_payment_at(text,text,bigint,timestamptz)
  to service_role;
grant execute on function public.studioflow_settle_payment_capture(text,text,bigint,timestamptz)
  to service_role;

comment on function public.studioflow_settle_payment_capture(text,text,bigint,timestamptz) is
  'Service-only settlement that honors a provider capture timestamp for late webhook/worker discovery.';

commit;