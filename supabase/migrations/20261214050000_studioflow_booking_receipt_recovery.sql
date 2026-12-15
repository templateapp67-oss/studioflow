-- Expose per-channel receipt failure reasons on the customer booking pass and
-- add a controlled service-role requeue for receipt rows parked by missing
-- operator configuration that can now be re-attempted.
--
-- The pass read model stays customer-scoped: no recipient addresses, provider
-- message ids or raw provider responses are returned. WhatsApp rows are only
-- requeued when the recorded error proves the provider never accepted a send;
-- ambiguous sends stay in review for a human.

begin;

create or replace function public.studioflow_customer_booking_pass(p_booking uuid)
returns jsonb language sql stable security definer set search_path='' as $function$
  select jsonb_build_object(
    'reference',coalesce(b.booking_reference,b.id::text),
    'revision',b.slot_revision,
    'slotPass',case when b.status='confirmed' and b.ends_at>now()
      and exists(select 1 from public.studioflow_booking_slot_passes p
                 where p.booking_id=b.id and p.code=b.slot_pass_code
                   and p.revision=b.slot_revision and p.invalidated_at is null)
      then b.slot_pass_code else null end,
    'status',b.status,'startsAt',b.starts_at,'endsAt',b.ends_at,
    'emailStatus',coalesce((select r.status from public.studioflow_booking_receipts r
      where r.booking_id=b.id and r.channel='customer_email'),'not_queued'),
    'emailStatusReason',(select coalesce(r.skip_reason,r.last_error_code)
      from public.studioflow_booking_receipts r
      where r.booking_id=b.id and r.channel='customer_email'),
    'whatsappStatus',coalesce((select r.status from public.studioflow_booking_receipts r
      where r.booking_id=b.id and r.channel='whatsapp'),'not_queued'),
    'whatsappStatusReason',(select coalesce(r.skip_reason,r.last_error_code)
      from public.studioflow_booking_receipts r
      where r.booking_id=b.id and r.channel='whatsapp')
  ) from public.studioflow_bookings b
  where b.id=p_booking and b.customer_id=(select auth.uid())
    and coalesce(b.payload->>'demo','false')<>'true';
$function$;

revoke all on function public.studioflow_customer_booking_pass(uuid) from public, anon, authenticated;
grant execute on function public.studioflow_customer_booking_pass(uuid) to authenticated;

create or replace function public.studioflow_requeue_booking_receipt(p_booking uuid, p_channel text)
returns boolean language plpgsql security invoker set search_path='' as $function$
begin
  update public.studioflow_booking_receipts r
     set status='pending',
         attempts=0,
         next_attempt_at=now(),
         last_error_code=null,
         skip_reason=null
   where r.booking_id=p_booking
     and r.channel=p_channel
     and r.channel in ('customer_email','admin_email','whatsapp')
     and r.provider_message_id is null
     and r.created_at>now()-interval '23 hours'
     and (
       case when r.channel='whatsapp' then
         r.status='review'
         and r.last_attempt_at is not null
         and (
           r.last_error_code in (
             'whatsapp_provider_not_configured','test_recipient_not_allowlisted',
             'invalid_receipt_delivery_mode','invalid_or_missing_recipient',
             'invalid_receipt_details','missing_appointment_datetime',
             'whatsapp_booking_lookup_failed','whatsapp_rate_limited'
           )
           or r.last_error_code like 'whatsapp_http_4%'
         )
       else
         r.status in ('review','skipped')
       end
     )
     and exists (
       select 1 from public.studioflow_bookings b
       where b.id=r.booking_id
         and b.status='confirmed'
         and b.starts_at>now()
         and coalesce(b.payload->>'demo','false')<>'true'
     );
  return found;
end;
$function$;

revoke all on function public.studioflow_requeue_booking_receipt(uuid, text) from public, anon, authenticated;
grant execute on function public.studioflow_requeue_booking_receipt(uuid, text) to service_role;

commit;
