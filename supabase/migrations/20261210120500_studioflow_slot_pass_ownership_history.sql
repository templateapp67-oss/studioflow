begin;

alter table public.studioflow_booking_slot_passes
  add column if not exists owner_id_at_issue uuid,
  add column if not exists customer_id_at_issue uuid;

-- Existing passes have no issuance snapshot. Record their current associations
-- once. Reapplying the migration must preserve any snapshots already captured.
update public.studioflow_booking_slot_passes as pass
set owner_id_at_issue = booking.owner_id,
    customer_id_at_issue = booking.customer_id
from public.studioflow_bookings as booking
where pass.booking_id = booking.id
  and pass.owner_id_at_issue is null;

create or replace function studioflow_private.capture_booking_pass_ownership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op = 'UPDATE' then
    if (new.slot_revision, new.slot_pass_code)
       is not distinct from (old.slot_revision, old.slot_pass_code) then
      return new;
    end if;
  end if;

  update public.studioflow_booking_slot_passes as pass
  set owner_id_at_issue = new.owner_id,
      customer_id_at_issue = new.customer_id
  where pass.booking_id = new.id
    and pass.revision = new.slot_revision
    and pass.code = new.slot_pass_code
    and pass.owner_id_at_issue is null;

  return new;
end;
$function$;

revoke all on function studioflow_private.capture_booking_pass_ownership()
  from public, anon, authenticated;

drop trigger if exists studioflow_capture_booking_pass_ownership on public.studioflow_bookings;
create trigger studioflow_capture_booking_pass_ownership
  after insert or update on public.studioflow_bookings
  for each row when (new.slot_pass_code is not null)
  execute function studioflow_private.capture_booking_pass_ownership();

commit;
