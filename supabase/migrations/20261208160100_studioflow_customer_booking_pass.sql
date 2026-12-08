begin;
-- Customer-only read model. The pass is an appointment reference, not an
-- authentication credential. No receipt addresses, provider IDs or errors escape.
alter table public.studioflow_bookings add column if not exists slot_pass_code text;
create unique index if not exists studioflow_booking_slot_pass_unique on public.studioflow_bookings(slot_pass_code) where slot_pass_code is not null;
create or replace function studioflow_private.assign_customer_booking_pass()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op = 'UPDATE' then
    new.slot_pass_code := old.slot_pass_code;
  else
    new.slot_pass_code := null;
  end if;
  if new.status = 'confirmed' and new.slot_pass_code is null and coalesce(new.payload->>'demo','false') <> 'true' then
    new.slot_pass_code := 'NX-' || upper(replace(new.id::text,'-',''));
  end if;
  return new;
end;
$$;
revoke all on function studioflow_private.assign_customer_booking_pass() from public, anon, authenticated;
drop trigger if exists studioflow_assign_customer_booking_pass on public.studioflow_bookings;
create trigger studioflow_assign_customer_booking_pass before insert or update on public.studioflow_bookings for each row execute function studioflow_private.assign_customer_booking_pass();
-- Backfill references only. Do not update status or enqueue historical messages.
update public.studioflow_bookings set slot_pass_code = 'NX-' || upper(replace(id::text,'-','')) where status='confirmed' and slot_pass_code is null and coalesce(payload->>'demo','false') <> 'true';
create or replace function public.studioflow_customer_booking_pass(p_booking uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'reference', b.id,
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
commit;
