-- Reconcile Phase 02 identifiers with the canonical Phase 07 pass.
-- Keep the existing receipt primary key and the existing pass trigger.
alter table public.studioflow_bookings add column if not exists booking_reference text;
create or replace function studioflow_private.booking_reference_guard()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' and old.booking_reference is not null then
    new.booking_reference := old.booking_reference;
  else
    new.booking_reference := upper(replace(new.id::text,'-',''));
  end if;
  return new;
end;
$$;
revoke all on function studioflow_private.booking_reference_guard() from public,anon,authenticated;
drop trigger if exists studioflow_booking_reference_guard on public.studioflow_bookings;
create trigger studioflow_booking_reference_guard before insert or update on public.studioflow_bookings
for each row execute function studioflow_private.booking_reference_guard();
update public.studioflow_bookings set booking_reference=upper(replace(id::text,'-','')) where booking_reference is null;
create unique index if not exists studioflow_bookings_booking_reference_uidx on public.studioflow_bookings(booking_reference);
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
  where b.id=p_booking and b.customer_id=(select auth.uid()) and coalesce(b.payload->>'demo','false') <> 'true';
$$;
revoke all on function public.studioflow_customer_booking_pass(uuid) from public, anon, authenticated;
grant execute on function public.studioflow_customer_booking_pass(uuid) to authenticated;
