-- Forward-only Iron & Ink branch repair. Preserves IST, tenant checks, age and per-artist cross-branch collision locks.
-- Never assign old bookings to a guessed location.
begin;
alter table public.ink_bookings add column if not exists branch_id uuid;
alter table public.ink_bookings drop constraint if exists ink_bookings_branch_fk;
alter table public.ink_bookings add constraint ink_bookings_branch_fk foreign key(site_id,branch_id) references public.branches(site_id,id) on delete restrict;
drop policy if exists ink_bookings_branch_staff_read on public.ink_bookings;
create policy ink_bookings_branch_staff_read on public.ink_bookings for select to authenticated
  using(branch_id is not null and exists(select 1 from public.studioflow_branch_staff_members m where m.site_id=ink_bookings.site_id and m.branch_id=ink_bookings.branch_id and m.user_id=(select auth.uid()) and m.is_active));
create index if not exists ink_bookings_branch_calendar_idx on public.ink_bookings(site_id,branch_id,booking_date,start_time) where branch_id is not null;
alter table public.ink_availability add column if not exists branch_id uuid;
alter table public.ink_availability drop constraint if exists ink_availability_branch_fk;
alter table public.ink_availability add constraint ink_availability_branch_fk foreign key(site_id,branch_id) references public.branches(site_id,id) on delete cascade;
alter table public.ink_availability drop constraint if exists ink_availability_site_id_artist_id_day_of_week_start_time_key;
create unique index if not exists ink_availability_branch_unique_idx on public.ink_availability(site_id,artist_id,day_of_week,start_time,coalesce(branch_id,'00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists ink_availability_branch_lookup_idx on public.ink_availability(site_id,branch_id,artist_id,day_of_week) where not is_off;

-- Preserve the deployed seed and its owner-only/default-content behavior;
-- adjust only the conflict target to match the branch-aware unique index.
do $seed$
declare original text:=pg_get_functiondef('public.seed_template12(uuid)'::regprocedure);
 anchor constant text:='on conflict(site_id,artist_id,day_of_week,start_time) do nothing;';
 replacement constant text:='on conflict(site_id,artist_id,day_of_week,start_time,(coalesce(branch_id,''00000000-0000-0000-0000-000000000000''::uuid))) do nothing;';
begin
 if strpos(original,replacement)>0 then return;end if;
 if strpos(original,anchor)=0 or strpos(substring(original from strpos(original,anchor)+length(anchor)),anchor)>0 then
  raise exception 'Unexpected Template 12 seed definition; review before branch migration';
 end if;
 execute replace(original,anchor,replacement);
end $seed$;

alter table public.ink_blocked_dates add column if not exists branch_id uuid;
alter table public.ink_blocked_dates drop constraint if exists ink_blocked_dates_branch_fk;
alter table public.ink_blocked_dates add constraint ink_blocked_dates_branch_fk foreign key(site_id,branch_id) references public.branches(site_id,id) on delete cascade;
alter table public.ink_blocked_dates drop constraint if exists ink_blocked_dates_site_id_artist_id_date_key;
create unique index if not exists ink_blocked_dates_branch_unique_idx on public.ink_blocked_dates(site_id,artist_id,date,coalesce(branch_id,'00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists ink_blocked_dates_branch_lookup_idx on public.ink_blocked_dates(site_id,branch_id,date);

create or replace function public.get_branch_available_slots(p_site_id uuid,p_artist_id uuid,p_date date,p_duration_min integer,p_branch_id uuid)
   returns table(start_time time,end_time time) language sql stable security definer set search_path='' as $body$
    with hours as (
     select studioflow_private.booking_time(coalesce(h->>'fromTime',h->>'opening_time',h->>'opens_at',h->>'start_time')) open_time,
            studioflow_private.booking_time(coalesce(h->>'toTime',h->>'closing_time',h->>'closes_at',h->>'end_time')) close_time
     from public.branches b cross join lateral jsonb_array_elements(case when jsonb_typeof(b.operating_hours)='array' then b.operating_hours else '[]'::jsonb end) h
     where b.site_id=p_site_id and b.id=p_branch_id and b.is_active
      and studioflow_private.booking_weekday(coalesce(h->>'day',h->>'day_of_week',h->>'weekday'))=extract(dow from p_date)::int
      and studioflow_private.booking_hours_enabled(h)
    ), windows as (
     select a.start_time avail_start,a.end_time avail_end from public.ink_availability a
     join public.ink_artists artist on artist.site_id=a.site_id and artist.id=a.artist_id and artist.is_active
     where a.site_id=p_site_id and a.artist_id=p_artist_id and a.day_of_week=extract(dow from p_date)::int and not a.is_off
      and (a.branch_id=p_branch_id or (a.branch_id is null
       and (select count(*) from public.branches b where b.site_id=p_site_id and b.is_active)=1
       and not exists(select 1 from public.ink_availability specific where specific.site_id=a.site_id and specific.artist_id=a.artist_id and specific.day_of_week=a.day_of_week and specific.branch_id=p_branch_id)))
    ), slots as (
     select s.slot,s.slot+make_interval(mins=>greatest(p_duration_min,30)) finish
     from windows w cross join hours h cross join lateral generate_series((p_date+w.avail_start)::timestamp,(p_date+w.avail_end-make_interval(mins=>greatest(p_duration_min,30)))::timestamp,interval '30 minutes') s(slot)
     where h.open_time is not null and h.close_time>h.open_time and s.slot>=p_date+h.open_time and s.slot+make_interval(mins=>greatest(p_duration_min,30))<=p_date+h.close_time
    )
    select distinct s.slot::time,s.finish::time from slots s
    where exists(select 1 from public.studioflow_websites w where w.owner_id=p_site_id and w.published_at<=now() and w.content->'profile'->>'businessType'='tattoo_studio')
     and p_duration_min between 1 and 1440
     and p_date between (now() at time zone 'Asia/Kolkata')::date and (now() at time zone 'Asia/Kolkata')::date+90
     and (s.slot at time zone 'Asia/Kolkata')>now()
     and not exists(select 1 from public.ink_blocked_dates d where d.site_id=p_site_id and d.date=p_date and (d.artist_id=p_artist_id or d.artist_id is null) and (d.branch_id=p_branch_id or d.branch_id is null))
     and not exists(select 1 from public.ink_bookings b where b.site_id=p_site_id and b.artist_id=p_artist_id and b.booking_date=p_date and b.status<>'cancelled'
      and tsrange(p_date+b.start_time,p_date+b.start_time+make_interval(mins=>greatest(coalesce((select c.duration_min from public.ink_categories c where c.site_id=b.site_id and c.id=b.category_id),60),30)),'[)') && tsrange(s.slot,s.finish,'[)'))
    order by 1
   $body$;
revoke all on function public.get_branch_available_slots(uuid,uuid,date,integer,uuid) from public,anon,authenticated;
grant execute on function public.get_branch_available_slots(uuid,uuid,date,integer,uuid) to anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION studioflow_ink_private.get_legacy_available_slots(p_site_id uuid, p_artist_id uuid, p_date date, p_duration_min integer DEFAULT 60)
 RETURNS TABLE(start_time time without time zone, end_time time without time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select s.slot::time,(s.slot+make_interval(mins=>greatest(p_duration_min,30)))::time
 from public.ink_availability a
 join public.ink_artists artist on artist.site_id=a.site_id and artist.id=a.artist_id and artist.is_active
 cross join lateral generate_series((p_date+a.start_time)::timestamp,(p_date+a.end_time-make_interval(mins=>greatest(p_duration_min,30)))::timestamp,interval '30 minutes') s(slot)
 where a.branch_id is null and a.site_id=p_site_id and a.artist_id=p_artist_id and a.day_of_week=extract(dow from p_date)::int and not a.is_off
  and exists(select 1 from public.studioflow_websites w where w.owner_id=p_site_id and w.published_at<=now() and w.content->'profile'->>'businessType'='tattoo_studio')
  and p_duration_min between 1 and 1440
  and p_date between (now() at time zone 'Asia/Kolkata')::date and (now() at time zone 'Asia/Kolkata')::date+90
  and (s.slot at time zone 'Asia/Kolkata')>now()
  and not exists(select 1 from public.ink_blocked_dates d where d.branch_id is null and d.site_id=p_site_id and d.date=p_date and (d.artist_id=p_artist_id or d.artist_id is null))
  and not exists(select 1 from public.ink_bookings b where b.site_id=p_site_id and b.artist_id=p_artist_id and b.booking_date=p_date and b.status<>'cancelled'
   and tsrange(p_date+b.start_time,p_date+b.start_time+make_interval(mins=>greatest(coalesce((select c.duration_min from public.ink_categories c where c.site_id=b.site_id and c.id=b.category_id),60),30)),'[)')
    && tsrange(s.slot,s.slot+make_interval(mins=>greatest(p_duration_min,30)),'[)'))
 order by s.slot
$function$
;
revoke all on function studioflow_ink_private.get_legacy_available_slots(uuid,uuid,date,integer) from public,anon,authenticated;
create or replace function public.get_available_slots(p_site_id uuid,p_artist_id uuid,p_date date,p_duration_min integer default 60)
returns table(start_time time,end_time time) language plpgsql stable security definer set search_path='' as $$
declare n bigint; branch uuid;
begin
 select count(*) into n from public.branches where site_id=p_site_id and is_active;
 if n>1 then return; end if;
 if n=1 then
  select id into branch from public.branches where site_id=p_site_id and is_active limit 1;
  return query select * from public.get_branch_available_slots(p_site_id,p_artist_id,p_date,p_duration_min,branch);
 else
  return query select * from studioflow_ink_private.get_legacy_available_slots(p_site_id,p_artist_id,p_date,p_duration_min);
 end if;
end $$;
revoke all on function public.get_available_slots(uuid,uuid,date,integer) from public,anon,authenticated;
grant execute on function public.get_available_slots(uuid,uuid,date,integer) to anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION studioflow_ink_private.validate_booking_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare cat public.ink_categories; settings public.ink_studio_settings; digits text; client_age integer; duration integer; selected_branch uuid; allowed boolean;
begin
 if new.site_id is null or not exists(select 1 from public.studioflow_accounts where user_id=new.site_id) then raise exception 'Unknown StudioFlow site'; end if;
 if tg_op='UPDATE' and auth.uid() is distinct from new.site_id then
  if new.status<>'cancelled' or (to_jsonb(new)-'status'-'updated_at') is distinct from (to_jsonb(old)-'status'-'updated_at') then raise exception 'Customers may only cancel their own booking'; end if;
  return new;
 end if;
 -- An owner moving or reopening a request must serialize with guest inserts,
 -- including overlapping durations at a different start time or location.
 -- Keep ordinary owner status/notes edits and customer cancellations unchanged.
 if tg_op='UPDATE' then
  if new.status<>'cancelled' and (old.status='cancelled'
    or (new.site_id,new.artist_id,new.booking_date,new.start_time,new.category_id)
       is distinct from (old.site_id,old.artist_id,old.booking_date,old.start_time,old.category_id)
    or (to_jsonb(new)->>'branch_id') is distinct from (to_jsonb(old)->>'branch_id')) then
   if new.branch_id is null then
    if (select count(*) from public.branches where site_id=new.site_id and is_active)>1 then raise exception 'Choose a location before booking'; end if;
    select id into new.branch_id from public.branches where site_id=new.site_id and is_active order by created_at,id limit 1;
   end if;
   if new.branch_id is not null and not exists(select 1 from public.branches where site_id=new.site_id and id=new.branch_id and is_active) then raise exception 'Selected location is unavailable'; end if;
   if current_setting('transaction_isolation')<>'read committed' then
    raise exception 'Tattoo appointment writes require READ COMMITTED isolation for conflict checks' using errcode='25001';
   end if;
   select * into cat from public.ink_categories where site_id=new.site_id and id=new.category_id and is_active;
   if cat.id is null or not exists(select 1 from public.ink_artists where site_id=new.site_id and id=new.artist_id and is_active) then
    raise exception 'Choose an active tattoo category and artist';
   end if;
   duration:=greatest(coalesce(cat.duration_min,60),30);
   perform pg_advisory_xact_lock(hashtextextended(new.site_id::text||new.artist_id::text||new.booking_date::text,12));
   if exists(select 1 from public.ink_bookings b where b.id<>old.id and b.site_id=new.site_id and b.artist_id=new.artist_id and b.booking_date=new.booking_date and b.status<>'cancelled'
    and tsrange(new.booking_date+new.start_time,(new.booking_date+new.start_time)+make_interval(mins=>duration),'[)')
     && tsrange(b.booking_date+b.start_time,(b.booking_date+b.start_time)+make_interval(mins=>greatest(coalesce((select c.duration_min from public.ink_categories c where c.site_id=b.site_id and c.id=b.category_id),60),30)),'[)')) then
    raise exception 'This artist already has a booking at that time' using errcode='23P01';
   end if;
  end if;
  return new;
 end if;
 if tg_op='INSERT' then
  if current_setting('transaction_isolation')<>'read committed' then
   raise exception 'Tattoo appointment writes require READ COMMITTED isolation for conflict checks' using errcode='25001';
  end if;
  digits:=regexp_replace(new.phone,'[^0-9]','','g');
  if length(digits)<10 or length(digits)>15 then raise exception 'Enter a valid phone number'; end if;
  if new.email<>'' and new.email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}$' then raise exception 'Enter a valid email address'; end if;
  select * into settings from public.ink_studio_settings where site_id=new.site_id;
  if settings.site_id is not null then
   if new.customer_birth_date is null then raise exception 'Date of birth is required to verify the studio age policy'; end if;
   client_age:=date_part('year',age((now() at time zone 'Asia/Kolkata')::date,new.customer_birth_date));
   if client_age<settings.min_age then raise exception 'Clients must be at least % years old',settings.min_age; end if;
  end if;
  select * into cat from public.ink_categories where site_id=new.site_id and id=new.category_id and is_active;
  if cat.id is null then raise exception 'Choose an active tattoo category'; end if;
  if not exists(select 1 from public.ink_artists where site_id=new.site_id and id=new.artist_id and is_active) then raise exception 'Choose an active artist'; end if;
  duration:=greatest(coalesce(cat.duration_min,60),30);
  perform pg_advisory_xact_lock(hashtextextended(new.site_id::text||new.artist_id::text||new.booking_date::text,12));
  if new.booking_date<(now() at time zone 'Asia/Kolkata')::date then raise exception 'Choose a future booking date'; end if;
  if (select count(*) from public.ink_bookings b where b.site_id=new.site_id and regexp_replace(b.phone,'[^0-9]','','g')=digits and b.created_at>now()-interval '10 minutes')>=3 then raise exception 'Too many booking attempts. Please try again later.'; end if;
   if new.branch_id is null then
    if (select count(*) from public.branches where site_id=new.site_id and is_active)>1 then raise exception 'Choose a location before booking'; end if;
    select id into new.branch_id from public.branches where site_id=new.site_id and is_active order by created_at,id limit 1;
   end if;
   if new.branch_id is not null and not exists(select 1 from public.branches where site_id=new.site_id and id=new.branch_id and is_active) then raise exception 'Selected location is unavailable'; end if;
  selected_branch:=new.branch_id;
  if selected_branch is not null then
   if to_regprocedure('public.get_branch_available_slots(uuid,uuid,date,integer,uuid)') is null then raise exception 'Location availability is unavailable'; end if;
   execute 'select exists(select 1 from public.get_branch_available_slots($1,$2,$3,$4,$5) s where s.start_time=$6)' into allowed using new.site_id,new.artist_id,new.booking_date,duration,selected_branch,new.start_time;
  else
   select exists(select 1 from public.get_available_slots(new.site_id,new.artist_id,new.booking_date,duration) s where s.start_time=new.start_time) into allowed;
  end if;
  if not coalesce(allowed,false) then raise exception 'That time is not available. Please choose another slot.'; end if;
  if exists(select 1 from public.ink_bookings b where b.site_id=new.site_id and b.artist_id=new.artist_id and b.booking_date=new.booking_date and b.status<>'cancelled'
   and tsrange(new.booking_date+new.start_time,(new.booking_date+new.start_time)+make_interval(mins=>duration),'[)')
    && tsrange(b.booking_date+b.start_time,(b.booking_date+b.start_time)+make_interval(mins=>greatest(coalesce((select c.duration_min from public.ink_categories c where c.site_id=b.site_id and c.id=b.category_id),60),30)),'[)')) then raise exception 'This artist already has a booking at that time'; end if;
  if cardinality(new.reference_images)>0 and exists(select 1 from unnest(new.reference_images) p where p !~ ('^'||new.site_id::text||'/')) then raise exception 'Reference images must use this site storage path'; end if;
 end if;
 return new;
end $function$;
revoke all on function studioflow_ink_private.validate_booking_write() from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.create_branch_booking(p_site_id uuid, p_branch_id uuid, p_customer_name text, p_phone text, p_email text, p_category_id uuid, p_artist_id uuid, p_booking_date date, p_start_time time without time zone, p_customer_birth_date date, p_size_cm numeric DEFAULT NULL::numeric, p_placement text DEFAULT ''::text, p_description text DEFAULT ''::text, p_reference_images text[] DEFAULT '{}'::text[])
 RETURNS ink_bookings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.ink_bookings; begin
 if p_branch_id is null then raise exception 'Choose a location before booking'; end if;
 if auth.uid() is not null and not exists(select 1 from public.studioflow_accounts a where a.user_id=p_site_id) then raise exception 'Unknown site'; end if;
 insert into public.ink_bookings(site_id,branch_id,customer_id,customer_name,phone,email,category_id,artist_id,booking_date,start_time,customer_birth_date,size_cm,placement,description,reference_images,status,deposit_paid)
 values(p_site_id,p_branch_id,auth.uid(),btrim(p_customer_name),btrim(p_phone),lower(btrim(coalesce(p_email,''))),p_category_id,p_artist_id,p_booking_date,p_start_time,p_customer_birth_date,p_size_cm,btrim(coalesce(p_placement,'')),btrim(coalesce(p_description,'')),coalesce(p_reference_images,'{}'),'pending',false)
 returning * into r; return r;
end $function$;
revoke all on function public.create_branch_booking(uuid,uuid,text,text,text,uuid,uuid,date,time,date,numeric,text,text,text[]) from public;
grant execute on function public.create_branch_booking(uuid,uuid,text,text,text,uuid,uuid,date,time,date,numeric,text,text,text[]) to anon,authenticated;
CREATE OR REPLACE FUNCTION public.get_template12_site(p_site_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  result jsonb;
BEGIN
  IF p_site_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- Owners may preview their own workspace before publishing.
  -- Everyone else must resolve a published Tattoo Studio website.
  IF auth.uid() IS DISTINCT FROM p_site_id
     AND NOT EXISTS (
       SELECT 1
       FROM public.studioflow_websites w
       WHERE w.owner_id = p_site_id and w.published_at<=now()
         AND w.content->'profile'->>'businessType' = 'tattoo_studio'
     ) THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
    'site_id', p_site_id,
    'branches',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'site_id',b.site_id,'name',b.name,'city',b.city,'address',b.address,'phone',b.phone,'is_active',b.is_active,'operating_hours',b.operating_hours) order by b.created_at,b.id) from public.branches b where b.site_id=p_site_id and b.is_active),'[]'::jsonb),
    'settings', (SELECT to_jsonb(s) FROM public.ink_studio_settings s WHERE s.site_id = p_site_id),
    'categories', coalesce((
      SELECT jsonb_agg(to_jsonb(c) ORDER BY c.sort_order, c.name)
      FROM public.ink_categories c
      WHERE c.site_id = p_site_id AND c.is_active
    ), '[]'::jsonb),
    'artists', coalesce((
      SELECT jsonb_agg(to_jsonb(a) ORDER BY a.sort_order, a.name)
      FROM public.ink_artists a
      WHERE a.site_id = p_site_id AND a.is_active
    ), '[]'::jsonb),
    'portfolio', coalesce((
      SELECT jsonb_agg(to_jsonb(p) ORDER BY p.is_featured DESC, p.sort_order, p.created_at DESC)
      FROM public.ink_portfolio p
      WHERE p.site_id = p_site_id AND p.is_published
    ), '[]'::jsonb),
    'pricing', coalesce((
      SELECT jsonb_agg(to_jsonb(p) ORDER BY p.price)
      FROM public.ink_pricing_plans p
      WHERE p.site_id = p_site_id AND p.is_active
    ), '[]'::jsonb),
    'testimonials', coalesce((
      SELECT jsonb_agg(to_jsonb(t) ORDER BY t.sort_order, t.created_at DESC)
      FROM public.ink_testimonials t
      WHERE t.site_id = p_site_id AND t.is_published
    ), '[]'::jsonb),
    'faqs', coalesce((
      SELECT jsonb_agg(to_jsonb(f) ORDER BY f.sort_order)
      FROM public.ink_faqs f
      WHERE f.site_id = p_site_id
    ), '[]'::jsonb),
    'aftercare', coalesce((
      SELECT jsonb_agg(to_jsonb(a) ORDER BY a.step_no)
      FROM public.ink_aftercare a
      WHERE a.site_id = p_site_id
    ), '[]'::jsonb),
    'blog', coalesce((
      SELECT jsonb_agg(to_jsonb(b) ORDER BY b.published_at DESC NULLS LAST)
      FROM public.ink_blog_posts b
      WHERE b.site_id = p_site_id AND b.is_published
    ), '[]'::jsonb)
  ) INTO result;

  IF result->'settings' = 'null'::jsonb THEN
    RETURN NULL;
  END IF;

  RETURN result;
END;
$function$;
revoke all on function public.get_template12_site(uuid) from public;
grant execute on function public.get_template12_site(uuid) to anon,authenticated;
commit;
