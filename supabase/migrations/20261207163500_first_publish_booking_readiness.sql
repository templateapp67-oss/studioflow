-- First publication must be backed by real, assigned and scheduled staff.
-- Existing live websites and autosave are not disabled by this migration.
begin;

create or replace function studioflow_private.require_booking_ready_first_publish()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  d jsonb;
  roster jsonb;
  menu jsonb;
  svc jsonb;
  branch_row record;
  duration_minutes integer;
  today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  has_bookable_service boolean := false;
  has_location boolean;
begin
  if new.published_at is null then return new; end if;
  if tg_op = 'UPDATE' then
    if old.published_at is not null then return new; end if;
  end if;

  select a.draft into d from public.studioflow_accounts a where a.user_id = new.owner_id;
  roster := case when jsonb_typeof(d->'stylists')='array' then d->'stylists' else '[]'::jsonb end;
  menu := case when jsonb_typeof(new.content->'services')='array' then new.content->'services' else '[]'::jsonb end;

  -- New owner-created profiles use staff-* IDs. Edited starter profiles must
  -- carry the explicit isTemplateSeed=false marker written by TeamManagement.
  if not exists (
    select 1 from jsonb_array_elements(roster) s
    where nullif(btrim(s->>'id'),'') is not null
      and nullif(btrim(s->>'name'),'') is not null
      and nullif(btrim(s->>'role'),'') is not null
      and lower(coalesce(s->>'status','Available'))='available'
      and lower(coalesce(s->>'isActive','true')) not in ('false','0')
      and (s->'isTemplateSeed'='false'::jsonb or
        (not (s ? 'isTemplateSeed') and s->>'id' like 'staff-%'))
  ) then
    raise exception 'Publishing blocked: add a real active professional in Team. An owner may create their own professional profile.' using errcode='22023';
  end if;

  if not exists(select 1 from public.branches b where b.site_id=new.owner_id and b.is_active) then
    raise exception 'Publishing blocked: configure an active salon location before publishing.' using errcode='22023';
  end if;

  for svc in select value from jsonb_array_elements(menu) where studioflow_private.booking_service_active(value)
  loop
    -- A clinic enquiry is not a timed online appointment.
    if new.content->'profile'->>'businessType'='skincare_clinic'
      and (svc->>'clinicFeeStatus'='on_request' or svc->'price'='null'::jsonb) then
      continue;
    end if;
    duration_minutes := studioflow_private.booking_duration(svc->>'durationMinutes');
    if duration_minutes is null or duration_minutes not between 1 and 1440 then
      raise exception 'Publishing blocked: configure a valid duration for service %.', svc->>'name' using errcode='22023';
    end if;
    if jsonb_typeof(svc->'price') is distinct from 'number' then
      raise exception 'Publishing blocked: configure a price for service %.', svc->>'name' using errcode='22023';
    end if;
    if (svc->>'price')::numeric < 0 then
      raise exception 'Publishing blocked: configure a nonnegative price for service %.', svc->>'name' using errcode='22023';
    end if;
    has_location := false;
    for branch_row in select b.id,b.name from public.branches b where b.site_id=new.owner_id and b.is_active
    loop
      if not studioflow_private.service_catalogue_available_at_branch(new.owner_id,jsonb_build_array(svc->>'id'),branch_row.id) then
        continue;
      end if;
      has_location := true;
      -- Reuse the authoritative booking staff window, including normalized
      -- shifts, branch precedence, explicit days off and business hours.
      -- Check recurring capacity, not temporary appointment occupancy.
      if not exists (
        select 1 from jsonb_array_elements(roster) s
        where nullif(btrim(s->>'id'),'') is not null
          and nullif(btrim(s->>'name'),'') is not null
          and nullif(btrim(s->>'role'),'') is not null
          and lower(coalesce(s->>'status','Available'))='available'
          and lower(coalesce(s->>'isActive','true')) not in ('false','0')
          and (s->'isTemplateSeed'='false'::jsonb or
            (not (s ? 'isTemplateSeed') and s->>'id' like 'staff-%'))
          and jsonb_typeof(s->'assignedServices')='array'
          and (s->'assignedServices') ? (svc->>'id')
          and exists(select 1 from jsonb_array_elements(
            case when jsonb_typeof(new.content->'stylists')='array' then new.content->'stylists' else '[]'::jsonb end
          ) p where p->>'id'=s->>'id')
          and studioflow_private.booking_staff_can_perform(s,jsonb_build_array(svc->>'id'),menu)
          and exists (
            select 1 from generate_series(0,6) day_offset(n)
            cross join lateral studioflow_private.booking_staff_window(new.owner_id,branch_row.id,today_ist+day_offset.n,s->>'id') win
            where extract(epoch from (win.closes_at-win.opens_at)) >= duration_minutes*60
          )
      ) then
        raise exception 'Publishing blocked: assign a real professional and valid working hours for service "%" at location "%".',svc->>'name',branch_row.name using errcode='22023';
      end if;
    end loop;
    if not has_location then
      raise exception 'Publishing blocked: assign service "%" to an active location.',svc->>'name' using errcode='22023';
    end if;
    has_bookable_service := true;
  end loop;
  if not has_bookable_service then
    raise exception 'Publishing blocked: configure at least one bookable service.' using errcode='22023';
  end if;
  return new;
end;
$function$;

revoke all on function studioflow_private.require_booking_ready_first_publish() from public,anon,authenticated;
drop trigger if exists studioflow_first_publish_booking_readiness on public.studioflow_websites;
-- AFTER sees the prospective website row when reusing the booking engine.
-- Raising an exception rolls back first publication atomically.
create trigger studioflow_first_publish_booking_readiness
after insert or update of published_at on public.studioflow_websites
for each row execute function studioflow_private.require_booking_ready_first_publish();

commit;
