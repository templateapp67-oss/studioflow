-- Restore automatic refund queuing when a captured booking is cancelled.
--
-- 20261122052119 re-created studioflow_private.update_booking with the staff
-- completion rules but did not carry forward the queue_captured_refund call
-- from backend/studioflow-pos-refunds.sql. Customer cancellation only calls
-- this RPC, so a captured 25% advance stayed in the payment ledger without a
-- refund job in a migrations-only deployment.
--
-- This forward migration restores the queue helper and re-installs the latest
-- update_booking definition with the cancellation hook. Caller contracts,
-- permissions, status checks and staff completion rules are unchanged.

begin;

create or replace function studioflow_private.queue_captured_refund(p_booking uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  -- Idempotent: only a captured payment that has not entered the refund
  -- lifecycle is moved into the queue. Repeated customer/owner/POS cancels
  -- cannot create a second refund job or reset an in-flight refund.
  update public.studioflow_payment_orders
     set status = 'refund_required',
         refund_status = 'required',
         refund_error = null
   where booking_id = p_booking
     and status = 'captured'
     and payment_id is not null;
end;
$function$;

revoke all on function studioflow_private.queue_captured_refund(uuid)
  from public, anon, authenticated;
grant execute on function studioflow_private.queue_captured_refund(uuid)
  to service_role;

create or replace function studioflow_private.update_booking(p_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  actor uuid := (select auth.uid());
  b public.studioflow_bookings;
  result jsonb;
  staff_completion boolean := false;
begin
  if actor is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select * into b from public.studioflow_bookings where id = p_id for update;
  if b.id is null then raise exception 'Booking unavailable' using errcode = '42501'; end if;
  if p_status not in ('cancelled', 'completed', 'confirmed') then raise exception 'Invalid status'; end if;

  if actor <> b.owner_id and actor <> b.customer_id then
    staff_completion := (
      p_status = 'completed'
      and public.studioflow_active_staff_owner() = b.owner_id
      and exists (
        select 1 from public.studioflow_staff_members m
        where m.user_id = actor
          and m.owner_id = b.owner_id
          and m.is_active is true
          and public.studioflow_current_staff_can(b.owner_id, 'complete_own_bookings')
          and b.stylist_id = public.studioflow_current_staff_id(b.owner_id)
          and public.studioflow_is_assigned_branch(
            b.owner_id,
            coalesce(b.branch_id::text, nullif(b.payload->>'branchId', ''))
          )
      )
    );
    if not staff_completion then raise exception 'Booking unavailable' using errcode = '42501'; end if;
  end if;

  if actor <> b.owner_id and p_status <> 'cancelled' and not staff_completion then
    raise exception 'Owner access required' using errcode = '42501';
  end if;
  if staff_completion and p_status <> 'completed' then
    raise exception 'Staff may only complete their own assigned appointment' using errcode = '42501';
  end if;
  if b.status in ('completed', 'cancelled') then raise exception 'This booking is already closed'; end if;
  if p_status = 'confirmed' and b.status = 'pending' then
    raise exception 'Advance payment must be verified by the payment provider before confirming';
  end if;
  if p_status = 'completed' and (b.status <> 'confirmed' or b.ends_at > now()) then
    raise exception 'Only confirmed past appointments can be completed';
  end if;

  -- A customer cancellation must leave a refund job just like the owner/POS
  -- refund action does. The worker claims refund_required rows; a later
  -- refundBooking call reuses the same queue/ledger state.
  if p_status = 'cancelled' then
    perform studioflow_private.queue_captured_refund(b.id);
  end if;

  update public.studioflow_bookings
  set status = p_status, payload = jsonb_set(payload, '{status}', to_jsonb(p_status))
  where id = p_id returning payload into result;
  return result;
end;
$function$;

comment on function studioflow_private.queue_captured_refund(uuid) is
  'Idempotently moves a captured booking payment into the refund queue on cancellation.';

commit;