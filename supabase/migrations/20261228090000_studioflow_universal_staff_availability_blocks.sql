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

create or replace function studioflow_private.booking_slots(p_slug text,p_services jsonb,p_date date,p_stylist text,p_branch uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare w public.studioflow_websites; d jsonb; roster jsonb; ids text[]; n integer; minutes integer; lead_hours numeric:=0; lead_text text; s jsonb; window_row record; candidate timestamp; ending timestamp; rows jsonb:='[]'::jsonb; result jsonb; is_available boolean; effective_branch uuid:=p_branch; branch_count integer; ist_today date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 if jsonb_typeof(p_services) is distinct from 'array' or jsonb_array_length(p_services) not between 1 and 10 or p_date is null or p_date<ist_today or p_date>ist_today+90 then return '[]'::jsonb; end if;
 if exists(select 1 from jsonb_array_elements(p_services) x where jsonb_typeof(x)<>'string') then return '[]'::jsonb; end if;
 select array_agg(distinct value) into ids from jsonb_array_elements_text(p_services);
 if coalesce(array_length(ids,1),0)<>jsonb_array_length(p_services) then return '[]'::jsonb; end if;
 select * into w from public.studioflow_websites where slug=p_slug and published_at<=now();
 if w.owner_id is null or jsonb_typeof(w.content->'services') is distinct from 'array' or jsonb_typeof(w.content->'stylists') is distinct from 'array' then return '[]'::jsonb; end if;
 if effective_branch is null then
  select count(*) into branch_count from public.branches b where b.site_id=w.owner_id and b.is_active;
  if branch_count>1 then return '[]'::jsonb; end if;
  if branch_count=1 then select b.id into effective_branch from public.branches b where b.site_id=w.owner_id and b.is_active limit 1;
  elsif exists(select 1 from public.branches b where b.site_id=w.owner_id) then return '[]'::jsonb; end if;
 end if;
 if effective_branch is not null and not exists(select 1 from public.branches b where b.site_id=w.owner_id and b.id=effective_branch and b.is_active) then return '[]'::jsonb; end if;
 if not studioflow_private.service_catalogue_available_at_branch(w.owner_id,p_services,effective_branch) then return '[]'::jsonb; end if;
 select count(*),sum(studioflow_private.booking_duration(x->>'durationMinutes'))
  into n,minutes from jsonb_array_elements(w.content->'services') x where x->>'id'=any(ids) and studioflow_private.booking_service_active(x);
 if n<>array_length(ids,1) or minutes is null or minutes<1 or minutes>1440
  or exists(select 1 from jsonb_array_elements(w.content->'services') x where x->>'id'=any(ids) and coalesce(studioflow_private.booking_duration(x->>'durationMinutes') between 1 and 1440,false)=false) then return '[]'::jsonb; end if;
 select draft into d from public.studioflow_accounts where user_id=w.owner_id;
 roster:=case when jsonb_typeof(d->'stylists')='array' then d->'stylists' else w.content->'stylists' end;
 lead_text:=coalesce(w.content->'profile'->'bookingRules'->>'leadHours',d->'extras'->>'bookingLeadHours','0');
 if lead_text ~ '^[0-9]+(\.[0-9]+)?$' then lead_hours:=least(2160,lead_text::numeric); end if;
 for s in select x from jsonb_array_elements(roster) x
  where (p_stylist in ('any','any_available','any-specialist') or x->>'id'=p_stylist)
   and lower(coalesce(x->>'status','Available'))='available'
   and coalesce(x->>'isActive','true')<>'false'
   and exists(select 1 from jsonb_array_elements(w.content->'stylists') pub where pub->>'id'=x->>'id')
   and studioflow_private.booking_staff_can_perform(x,p_services,w.content->'services' || case when jsonb_typeof(d->'services')='array' then d->'services' else '[]'::jsonb end)
 loop
  select * into window_row from studioflow_private.booking_staff_window(w.owner_id,effective_branch,p_date,s->>'id');
  if not found then continue; end if;
  for candidate in select generate_series(p_date+window_row.grid_start,p_date+window_row.closes_at,interval '30 minutes') loop
   ending:=candidate+minutes*interval '1 minute';
   if candidate::time<window_row.opens_at or ending>p_date+window_row.closes_at then continue; end if;
   if not studioflow_private.booking_bundle_window_allowed(p_slug,p_services,p_date,s->>'id',candidate::time) then continue; end if;
   is_available:=(candidate at time zone 'Asia/Kolkata')>now()+lead_hours*interval '1 hour'
    and (candidate at time zone 'Asia/Kolkata')<=now()+interval '90 days'
    and not exists(select 1 from public.studioflow_bookings b
     where b.owner_id=w.owner_id and b.stylist_id=s->>'id' and b.status in ('pending','confirmed')
      and (b.status='confirmed' or b.hold_expires_at is null or b.hold_expires_at>now())
      and b.starts_at<(ending at time zone 'Asia/Kolkata') and b.ends_at>(candidate at time zone 'Asia/Kolkata'))
    and not studioflow_private.booking_staff_blocked(w.owner_id,effective_branch,p_date,s->>'id',candidate::time,ending::time);
   rows:=rows||jsonb_build_array(jsonb_build_object('time',to_char(candidate,'HH24:MI'),'label',to_char(candidate,'HH12:MI AM'),'staff',s->>'id','available',is_available));
  end loop;
 end loop;
 select coalesce(jsonb_agg(jsonb_build_object('time',time,'label',label,'available',available,'stylistId',staff)
  ||case when effective_branch is not null then jsonb_build_object('branchId',effective_branch,'branchName',(select name from public.branches where id=effective_branch)) else '{}'::jsonb end order by time),'[]'::jsonb) into result
 from (select x->>'time' time,min(x->>'label') label,bool_or((x->>'available')::boolean) available,min(x->>'staff') filter(where (x->>'available')::boolean) staff
  from jsonb_array_elements(rows) x group by x->>'time') grouped;
 return result;
end $$;

create or replace function studioflow_private.validate_studioflow_booking_branch()
returns trigger language plpgsql security definer set search_path='' as $$
declare selected uuid; local_day date; local_start time; local_end time;
begin
 selected:=coalesce(new.branch_id,nullif(current_setting('studioflow.branch_id',true),'')::uuid,nullif(new.payload->>'branchId','')::uuid);
 if selected is null then
  select id into selected from public.branches where site_id=new.owner_id and is_active order by created_at,id limit 1;
  if (select count(*) from public.branches where site_id=new.owner_id and is_active)>1 then raise exception 'Choose a location before booking'; end if;
 end if;
 if selected is null then
  -- Legacy salons with no branches at all may use their own configured hours;
  -- deliberately deactivated locations must not become bookable by fallback.
  if exists(select 1 from public.branches where site_id=new.owner_id) then raise exception 'Selected location is unavailable'; end if;
 elsif not exists(select 1 from public.branches where site_id=new.owner_id and id=selected and is_active) then raise exception 'Selected location is unavailable'; end if;
 local_day:=(new.starts_at at time zone 'Asia/Kolkata')::date;
 local_start:=(new.starts_at at time zone 'Asia/Kolkata')::time;
 local_end:=(new.ends_at at time zone 'Asia/Kolkata')::time;
 if (new.ends_at at time zone 'Asia/Kolkata')::date<>local_day or local_end<=local_start
  or not exists(select 1 from studioflow_private.booking_staff_window(new.owner_id,selected,local_day,new.stylist_id) x
   where local_start>=x.opens_at and local_end<=x.closes_at)
  or studioflow_private.booking_staff_blocked(new.owner_id,selected,local_day,new.stylist_id,local_start,local_end) then
  raise exception 'Specialist is not available at this location and time';
 end if;
 if selected is not null then
  new.branch_id:=selected;
  new.payload:=coalesce(new.payload,'{}'::jsonb)||jsonb_build_object('branchId',selected,'branchName',(select name from public.branches where id=selected));
 end if;
 return new;
end $$;

notify pgrst, 'reload schema';
commit;
