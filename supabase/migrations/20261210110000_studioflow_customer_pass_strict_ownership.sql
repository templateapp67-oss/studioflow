-- Explicitly require an authenticated customer identity; owner/POS write paths are unchanged.
create or replace function public.studioflow_customer_booking_pass(p_booking uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'reference', coalesce(b.booking_reference,b.id::text),
    'slotPass', case when b.status='confirmed' and b.ends_at > now() then b.slot_pass_code else null end,
    'status', b.status,
    'startsAt', b.starts_at,
    'endsAt', b.ends_at,
    'emailStatus', coalesce((select r.status from public.studioflow_booking_receipts r where r.booking_id=b.id and r.channel='customer_email'),'not_queued'),
    'whatsappStatus', coalesce((select r.status from public.studioflow_booking_receipts r where r.booking_id=b.id and r.channel='whatsapp'),'not_queued')
  )
  from public.studioflow_bookings b
  where b.id=p_booking and (select auth.uid()) is not null and b.customer_id is not null and b.customer_id=(select auth.uid()) and coalesce(b.payload->>'demo','false') <> 'true';
$$;
revoke all on function public.studioflow_customer_booking_pass(uuid) from public, anon, authenticated;
grant execute on function public.studioflow_customer_booking_pass(uuid) to authenticated;
