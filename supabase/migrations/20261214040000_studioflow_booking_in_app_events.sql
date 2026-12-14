begin;

create or replace function studioflow_private.enqueue_booking_in_app_notifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := (select auth.uid());
  customer_link text := '/customer-app?tab=bookings&booking=' || new.id::text;
  owner_link constant text := '/?module=20';
  first_confirmation boolean := false;
  revision_suffix text := ':' || new.slot_revision::text;
begin
  if coalesce(new.payload->>'demo', 'false') = 'true' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    first_confirmation := new.status = 'confirmed';
  elsif old.status = 'pending' and new.status = 'confirmed' then
    first_confirmation := true;
  end if;

  if first_confirmation then
    insert into public.in_app_notifications(owner_id, type, title, message, link, booking_id, dedupe_key)
    select recipient, event_type, title, message, link, new.id, new.id::text || ':' || event_type
    from (values
      (case when actor_id is distinct from new.owner_id then new.owner_id end,
       'salon_booking_confirmed', 'New confirmed booking', 'A customer’s appointment is confirmed.', owner_link),
      (new.customer_id, 'customer_booking_confirmed', 'Appointment confirmed',
       'Your salon appointment is confirmed.', customer_link)
    ) as notices(recipient, event_type, title, message, link)
    where recipient is not null
    on conflict (owner_id, dedupe_key) where dedupe_key is not null do nothing;
  elsif tg_op = 'UPDATE' and old.status = 'confirmed' then
    if actor_id = old.customer_id and actor_id is distinct from old.owner_id then
      if new.status = 'confirmed' and new.slot_revision > old.slot_revision
         and (new.starts_at, new.ends_at, new.stylist_id, new.branch_id)
             is distinct from (old.starts_at, old.ends_at, old.stylist_id, old.branch_id) then
        insert into public.in_app_notifications(owner_id, type, title, message, link, booking_id, dedupe_key)
        values (old.owner_id, 'customer_booking_rescheduled', 'Appointment rescheduled',
          'A customer changed their appointment time.', owner_link, new.id,
          new.id::text || ':customer_booking_rescheduled' || revision_suffix)
        on conflict (owner_id, dedupe_key) where dedupe_key is not null do nothing;
      elsif new.status = 'cancelled'
         and coalesce(current_setting('studioflow.android_temporary_move', true), '') <> 'yes' then
        insert into public.in_app_notifications(owner_id, type, title, message, link, booking_id, dedupe_key)
        values (old.owner_id, 'customer_booking_cancelled', 'Customer cancelled an appointment',
          'A customer cancelled their confirmed appointment.', owner_link, new.id,
          new.id::text || ':customer_booking_cancelled' || revision_suffix)
        on conflict (owner_id, dedupe_key) where dedupe_key is not null do nothing;
      end if;
    elsif new.status = 'cancelled' and actor_id = old.owner_id
        and old.customer_id is not null and actor_id is distinct from old.customer_id then
      insert into public.in_app_notifications(owner_id, type, title, message, link, booking_id, dedupe_key)
      values (old.customer_id, 'salon_booking_cancelled', 'Appointment cancelled',
        'The salon cancelled your appointment.', customer_link, new.id,
        new.id::text || ':salon_booking_cancelled' || revision_suffix)
      on conflict (owner_id, dedupe_key) where dedupe_key is not null do nothing;
    end if;
  end if;
  return new;
end;
$function$;

revoke all on function studioflow_private.enqueue_booking_in_app_notifications()
  from public, anon, authenticated;

drop trigger if exists studioflow_booking_in_app_notifications on public.studioflow_bookings;
create trigger studioflow_booking_in_app_notifications
after insert or update on public.studioflow_bookings
for each row execute function studioflow_private.enqueue_booking_in_app_notifications();

do $publication$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public'
       and tablename = 'in_app_notifications'
  ) then
    alter publication supabase_realtime add table public.in_app_notifications;
  end if;
end;
$publication$;

commit;
