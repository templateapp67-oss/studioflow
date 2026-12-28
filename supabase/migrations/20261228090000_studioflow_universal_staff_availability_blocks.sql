-- Section 02: extend the existing StudioFlow availability engine for every
-- staff break, approved leave, weekly off, date-specific holiday and closure.
-- No second slot calculator or public schedule read model is introduced.
begin;

do $preflight$
begin
  if to_regclass('public.salon_staff_attendance_profiles') is null
     or to_regclass('public.salon_staff_attendance_shifts') is null
     or to_regclass('public.salon_staff_attendance_records') is null
     or to_regclass('public.salon_staff_leave_requests') is null then
    raise exception 'Section 02 requires the existing salon staff attendance and leave tables';
  end if;
end
$preflight$;

create or replace function studioflow_private.booking_staff_blocked(
  p_owner uuid, p_branch uuid, p_day date, p_staff text, p_start time, p_end time
)
returns boolean language plpgsql stable security definer set search_path = '' as $function$
declare
  draft jsonb; site_content jsonb; profile jsonb; calendar_blocks jsonb; roster jsonb;
  staff jsonb; branch_name text; staff_schedule jsonb; day_entry jsonb; break_entry jsonb;
  calendar_block jsonb; mens jsonb; block_scope text; block_start date; block_end date;
  blocked_from time; blocked_to time;
begin
  if p_owner is null or p_day is null or p_staff is null or p_start is null or p_end is null or p_end <= p_start then return true; end if;
  select a.draft into draft from public.studioflow_accounts a where a.user_id=p_owner;
  select w.content into site_content from public.studioflow_websites w where w.owner_id=p_owner;
  profile:=coalesce(draft->'profile',site_content->'profile','{}'::jsonb);
  calendar_blocks:=coalesce(draft->'profile'->'bookingBlocks',site_content->'profile'->'bookingBlocks','[]'::jsonb);
  roster:=case when jsonb_typeof(draft->'stylists')='array' then draft->'stylists'
    when jsonb_typeof(site_content->'stylists')='array' then site_content->'stylists' else '[]'::jsonb end;
  select s into staff from jsonb_array_elements(roster) s where s->>'id'=p_staff limit 1;
  if staff is null or lower(coalesce(staff->>'status','Available'))<>'available'
    or lower(coalesce(staff->>'isActive','true')) in ('false','0') then return true; end if;
  if exists(select 1 from public.salon_staff_attendance_profiles ap where ap.owner_id=p_owner and ap.staff_key=p_staff and ap.active=false) then return true; end if;
  if exists(select 1 from public.salon_staff_attendance_shifts sh where sh.owner_id=p_owner and sh.staff_key=p_staff
    and sh.weekday=extract(dow from p_day)::smallint and sh.is_weekly_off=true) then return true; end if;
  if exists(select 1 from public.salon_staff_attendance_records ar where ar.owner_id=p_owner and ar.staff_key=p_staff
    and ar.attendance_date=p_day and ar.status in ('absent','on_leave','holiday','weekly_off')) then return true; end if;
  if exists(select 1 from public.salon_staff_leave_requests lr where lr.owner_id=p_owner and lr.staff_key=p_staff
    and lower(lr.status)='approved' and p_day between lr.start_date and lr.end_date) then return true; end if;
  if exists(select 1 from public.salon_staff_attendance_records ar where ar.owner_id=p_owner and ar.staff_key=p_staff
    and ar.attendance_date=p_day and ((ar.active_break_started_at is not null and (p_day+p_end) at time zone 'Asia/Kolkata'>ar.active_break_started_at)
      or (ar.check_out is not null and (p_day+p_end) at time zone 'Asia/Kolkata'>ar.check_out))) then return true; end if;
  mens:=coalesce(profile->'mensStudio','{}'::jsonb);
  if jsonb_typeof(mens->'holidays')='array' and (mens->'holidays') ? p_day::text then return true; end if;
  if jsonb_typeof(mens->'leave')='array' and exists(select 1 from jsonb_array_elements(mens->'leave') l
    where l->>'staffId'=p_staff and coalesce(l->>'from','') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      and coalesce(l->>'to','') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      and p_day between (l->>'from')::date and (l->>'to')::date) then return true; end if;
  if p_branch is not null then
    select b.name into branch_name from public.branches b where b.site_id=p_owner and b.id=p_branch and b.is_active;
    staff_schedule:=studioflow_private.booking_workspace_branch_schedule(profile,staff,p_branch,branch_name);
    if jsonb_typeof(staff->'branchSchedules')='array' and jsonb_typeof(staff_schedule) is distinct from 'array' then return true; end if;
    if jsonb_typeof(staff_schedule) is distinct from 'array' and jsonb_typeof(staff->'branchSchedules') is distinct from 'array' then staff_schedule:=staff->'schedule'; end if;
  else staff_schedule:=staff->'schedule'; end if;
  if jsonb_typeof(staff_schedule)='array' then
    select entry into day_entry from jsonb_array_elements(staff_schedule) entry
      where studioflow_private.booking_weekday(coalesce(entry->>'day',entry->>'day_of_week',entry->>'weekday'))=extract(dow from p_day)::integer limit 1;
    if jsonb_typeof(day_entry->'breaks')='array' then
      for break_entry in select value from jsonb_array_elements(day_entry->'breaks') loop
        blocked_from:=studioflow_private.booking_time(coalesce(break_entry->>'fromTime',break_entry->>'start_time'));
        blocked_to:=studioflow_private.booking_time(coalesce(break_entry->>'toTime',break_entry->>'end_time'));
        if blocked_from is null or blocked_to is null or blocked_to<=blocked_from then return true; end if;
        if p_start<blocked_to and p_end>blocked_from then return true; end if;
      end loop;
    elsif day_entry ? 'breakFromTime' or day_entry ? 'breakToTime' then
      blocked_from:=studioflow_private.booking_time(day_entry->>'breakFromTime'); blocked_to:=studioflow_private.booking_time(day_entry->>'breakToTime');
      if blocked_from is null or blocked_to is null or blocked_to<=blocked_from then return true; end if;
      if p_start<blocked_to and p_end>blocked_from then return true; end if;
    end if;
  end if;
  if jsonb_typeof(mens->'breaks')='array' and exists(select 1 from jsonb_array_elements(mens->'breaks') b
    where b->>'staffId'=p_staff and studioflow_private.booking_time(b->>'fromTime') is not null
      and studioflow_private.booking_time(b->>'toTime') is not null
      and studioflow_private.booking_time(b->>'toTime')>studioflow_private.booking_time(b->>'fromTime')
      and p_start<studioflow_private.booking_time(b->>'toTime') and p_end>studioflow_private.booking_time(b->>'fromTime')) then return true; end if;
  if jsonb_typeof(calendar_blocks)='array' then
    for calendar_block in select value from jsonb_array_elements(calendar_blocks) loop
      block_scope:=coalesce(calendar_block->>'scope','');
      if block_scope='salon' or (block_scope='branch' and calendar_block->>'branchId'=p_branch::text)
        or (block_scope='staff' and calendar_block->>'staffId'=p_staff
          and (nullif(calendar_block->>'branchId','') is null or calendar_block->>'branchId'=p_branch::text)) then
        if coalesce(calendar_block->>'startDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
          or coalesce(calendar_block->>'endDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return true; end if;
        block_start:=(calendar_block->>'startDate')::date; block_end:=(calendar_block->>'endDate')::date;
        if block_end<block_start then return true; end if;
        if p_day between block_start and block_end then
          if nullif(calendar_block->>'fromTime','') is null and nullif(calendar_block->>'toTime','') is null then return true; end if;
          blocked_from:=studioflow_private.booking_time(calendar_block->>'fromTime'); blocked_to:=studioflow_private.booking_time(calendar_block->>'toTime');
          if blocked_from is null or blocked_to is null or blocked_to<=blocked_from then return true; end if;
          if p_start<blocked_to and p_end>blocked_from then return true; end if;
        end if;
      end if;
    end loop;
  end if;
  return false;
end $function$;
revoke all on function studioflow_private.booking_staff_blocked(uuid,uuid,date,text,time,time) from public,anon,authenticated;

do $availability$
declare original_definition text; patched_definition text;
  old_anchor text := 'and b.starts_at<(ending at time zone ''Asia/Kolkata'') and b.ends_at>(candidate at time zone ''Asia/Kolkata''));';
  new_anchor text := 'and b.starts_at<(ending at time zone ''Asia/Kolkata'') and b.ends_at>(candidate at time zone ''Asia/Kolkata''))
    and not studioflow_private.booking_staff_blocked(w.owner_id,effective_branch,p_date,s->>''id'',candidate::time,ending::time);';
begin
  select pg_get_functiondef('studioflow_private.booking_slots(text,jsonb,date,text,uuid)'::regprocedure) into original_definition;
  patched_definition:=replace(original_definition,old_anchor,new_anchor);
  if patched_definition=original_definition then raise exception 'Could not locate the canonical booking_slots conflict-check anchor'; end if;
  execute patched_definition;
end $availability$;

do $write_guard$
declare original_definition text; patched_definition text;
  old_anchor text := 'or not exists(select 1 from studioflow_private.booking_staff_window(new.owner_id,selected,local_day,new.stylist_id) x
   where local_start>=x.opens_at and local_end<=x.closes_at) then';
  new_anchor text := 'or not exists(select 1 from studioflow_private.booking_staff_window(new.owner_id,selected,local_day,new.stylist_id) x
   where local_start>=x.opens_at and local_end<=x.closes_at)
  or studioflow_private.booking_staff_blocked(new.owner_id,selected,local_day,new.stylist_id,local_start,local_end) then';
begin
  select pg_get_functiondef('studioflow_private.validate_studioflow_booking_branch()'::regprocedure) into original_definition;
  patched_definition:=replace(original_definition,old_anchor,new_anchor);
  if patched_definition=original_definition then raise exception 'Could not locate the booking branch guard schedule-check anchor'; end if;
  execute patched_definition;
end $write_guard$;
notify pgrst, 'reload schema';
commit;
