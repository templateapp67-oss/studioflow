-- Section 03: persisted service-start and completion lifecycle.
-- A started appointment remains an active slot conflict until it is completed.
begin;

alter table public.studioflow_bookings
  drop constraint if exists studioflow_bookings_status_check;
alter table public.studioflow_bookings
  add constraint studioflow_bookings_status_check
  check (status in ('pending','confirmed','in_progress','completed','cancelled'));

alter table public.studioflow_booking_lifecycle_events
  drop constraint if exists studioflow_booking_lifecycle_events_kind_check;
alter table public.studioflow_booking_lifecycle_events
  add constraint studioflow_booking_lifecycle_events_kind_check
  check (kind in ('confirmed','in_progress','rescheduled','cancelled','completed'));

-- Preserve every existing booking/RPC implementation and extend only its
-- active-overlap predicates. This includes public, branch, Android and
-- cross-ledger booking paths that delegate to these canonical functions.
do $migration$
declare
  item record;
  definition text;
  updated_definition text;
  booking_slots_updated boolean := false;
  conflict_guard_updated boolean := false;
begin
  for item in
    select p.oid, n.nspname, p.proname
      from pg_proc p
      join pg_namespace n on n.oid=p.pronamespace
     where n.nspname in ('studioflow_private','studioflow_android_private')
       and p.prokind='f'
       and (pg_get_functiondef(p.oid) like '%status in (''pending'',''confirmed'')%'
         or pg_get_functiondef(p.oid) like '%new.status not in (''pending'',''confirmed'')%')
  loop
    definition:=pg_get_functiondef(item.oid);
    updated_definition:=replace(definition,
      'status in (''pending'',''confirmed'')',
      'status in (''pending'',''confirmed'',''in_progress'')');
    updated_definition:=replace(updated_definition,
      'new.status not in (''pending'',''confirmed'')',
      'new.status not in (''pending'',''confirmed'',''in_progress'')');
    if updated_definition is distinct from definition then
      execute updated_definition;
      if item.proname='booking_slots' then booking_slots_updated:=true; end if;
      if item.proname='guard_booking_conflict' then conflict_guard_updated:=true; end if;
    end if;
  end loop;
  if not booking_slots_updated then
    raise exception 'Section 03 could not extend canonical booking_slots active-state checks';
  end if;
  if not conflict_guard_updated then
    raise exception 'Section 03 could not extend the canonical booking conflict write guard';
  end if;
end;
$migration$;

-- Keep the normalized-ledger check aware of the active canonical state.
create or replace function studioflow_private.canonical_owner_conflict(
  p_owner uuid, p_starts timestamptz, p_ends timestamptz
) returns boolean
language plpgsql stable security definer set search_path='' as $function$
begin
  if p_owner is null or p_starts is null or p_ends is null or p_ends<=p_starts then
    return true;
  end if;
  return exists(
    select 1 from public.studioflow_bookings b
     where b.owner_id=p_owner
       and b.status in ('pending','confirmed','in_progress')
       and (b.status in ('confirmed','in_progress')
         or b.hold_expires_at is null or b.hold_expires_at>now())
       and b.starts_at<p_ends and b.ends_at>p_starts
  );
end;
$function$;

-- Starting a service is permitted to the salon owner or the assigned active
-- staff member with complete_own_bookings. Customers can still cancel only
-- before service starts. Payment confirmation remains provider-owned.
create or replace function studioflow_private.update_booking(p_id uuid,p_status text)
returns jsonb
language plpgsql security definer set search_path=''
as $function$
declare
  actor uuid := (select auth.uid());
  b public.studioflow_bookings;
  result jsonb;
  staff_action boolean := false;
begin
  if actor is null then
    raise exception 'Sign in required' using errcode='42501';
  end if;

  select * into b
    from public.studioflow_bookings
   where id=p_id
   for update;

  if b.id is null then
    raise exception 'Booking unavailable' using errcode='42501';
  end if;
  if p_status not in ('cancelled','completed','confirmed','in_progress') then
    raise exception 'Invalid status' using errcode='22023';
  end if;

  if b.status=p_status then
    if actor=b.owner_id or (actor=b.customer_id and p_status='cancelled') then
      return b.payload;
    end if;
    if p_status in ('in_progress','completed')
       and public.studioflow_active_staff_owner()=b.owner_id
       and exists(
         select 1 from public.studioflow_staff_members m
          where m.user_id=actor and m.owner_id=b.owner_id and m.is_active is true
            and (
              (public.studioflow_current_staff_can(b.owner_id,'complete_own_bookings')
                and b.stylist_id=public.studioflow_current_staff_id(b.owner_id))
              or public.studioflow_current_staff_can(b.owner_id,'manage_checkins')
            )
            and public.studioflow_is_assigned_branch(
              b.owner_id,coalesce(b.branch_id::text,nullif(b.payload->>'branchId','')))
       ) then
      return b.payload;
    end if;
    raise exception 'Booking unavailable' using errcode='42501';
  end if;

  if actor<>b.owner_id and actor<>b.customer_id then
    staff_action:=(
      p_status in ('in_progress','completed')
      and public.studioflow_active_staff_owner()=b.owner_id
      and exists(
        select 1 from public.studioflow_staff_members m
         where m.user_id=actor
           and m.owner_id=b.owner_id
           and m.is_active is true
           and (
             (public.studioflow_current_staff_can(b.owner_id,'complete_own_bookings')
               and b.stylist_id=public.studioflow_current_staff_id(b.owner_id))
             or public.studioflow_current_staff_can(b.owner_id,'manage_checkins')
           )
           and public.studioflow_is_assigned_branch(
             b.owner_id,
             coalesce(b.branch_id::text,nullif(b.payload->>'branchId','')))
      )
    );
    if not staff_action then
      raise exception 'Booking unavailable' using errcode='42501';
    end if;
  end if;

  if actor<>b.owner_id and p_status<>'cancelled' and not staff_action then
    raise exception 'Owner access required' using errcode='42501';
  end if;
  if staff_action and p_status not in ('in_progress','completed') then
    raise exception 'Staff may only start or complete their own assigned appointment'
      using errcode='42501';
  end if;

  if b.status in ('completed','cancelled') then
    raise exception 'This booking is already closed';
  end if;
  if p_status='confirmed' and b.status='pending' then
    raise exception 'Advance payment must be verified by the payment provider before confirming';
  end if;
  if p_status='in_progress' then
    if b.status<>'confirmed' then
      raise exception 'Only a confirmed appointment can be started';
    end if;
    if b.starts_at>now() then
      raise exception 'The appointment cannot start before its scheduled time';
    end if;
  end if;
  if p_status='completed' then
    if b.status not in ('confirmed','in_progress') or b.ends_at>now() then
      raise exception 'Only a started or past confirmed appointment can be completed after its scheduled end';
    end if;
  end if;
  if p_status='cancelled' and b.status='in_progress' then
    raise exception 'Service has started. Contact the salon to resolve this appointment.';
  end if;
  if b.status='in_progress' and p_status<>'completed' then
    raise exception 'An in-progress service can only move to completed; it cannot be reset to another state.';
  end if;

  update public.studioflow_bookings
     set status=p_status,
         payload=coalesce(payload,'{}'::jsonb)
           || jsonb_build_object('status',p_status)
           || case
                when p_status='in_progress' then jsonb_build_object('startedAt',now())
                when p_status='completed' then jsonb_build_object('completedAt',now())
                when p_status='cancelled' then jsonb_build_object('cancelledAt',now())
                else '{}'::jsonb
              end
   where id=p_id
   returning payload into result;

  return result;
end;
$function$;

-- Record the start transition in the same immutable lifecycle event log.
-- No customer message is sent for this event; confirmation/cancellation/
-- reschedule delivery behavior remains owned by the existing outbox workers.
create or replace function studioflow_private.record_booking_in_progress()
returns trigger
language plpgsql security definer set search_path=''
as $function$
begin
  if old.status is distinct from new.status and new.status='in_progress' then
    insert into public.studioflow_booking_lifecycle_events(
      booking_id,event_key,kind,revision,actor_id,previous,current
    ) values (
      new.id,
      new.id::text||':in_progress:'||new.slot_revision::text,
      'in_progress',
      new.slot_revision,
      (select auth.uid()),
      jsonb_build_object(
        'status',old.status,'startsAt',old.starts_at,'endsAt',old.ends_at,
        'stylistId',old.stylist_id,'branchId',old.branch_id,'revision',old.slot_revision,
        'slotPass',old.slot_pass_code
      ),
      jsonb_build_object(
        'status',new.status,'startsAt',new.starts_at,'endsAt',new.ends_at,
        'stylistId',new.stylist_id,'branchId',new.branch_id,'revision',new.slot_revision,
        'slotPass',new.slot_pass_code
      )
    ) on conflict(event_key) do nothing;
  end if;
  return new;
end;
$function$;
revoke all on function studioflow_private.record_booking_in_progress() from public,anon,authenticated,service_role;
drop trigger if exists studioflow_record_booking_in_progress on public.studioflow_bookings;
create trigger studioflow_record_booking_in_progress
  after update of status on public.studioflow_bookings
  for each row
  when (old.status is distinct from new.status and new.status='in_progress')
  execute function studioflow_private.record_booking_in_progress();

notify pgrst,'reload schema';
commit;
