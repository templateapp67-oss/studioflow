
begin;

-- Published unisex-template content only; owners may preview their own site.
create or replace function public.get_aura_template_sections(p_slug text)
returns jsonb
language sql
security definer
set search_path = pg_catalog, auth, public
as $function$
  select coalesce(
    jsonb_object_agg(
      s.section_key,
      jsonb_build_object(
        'content', case when s.is_visible then s.section_content else '{}'::jsonb end,
        'settings', case when s.is_visible then s.section_settings else '{}'::jsonb end,
        'isVisible', s.is_visible,
        'displayOrder', s.display_order,
        'updatedAt', s.updated_at
      )
    ),
    '{}'::jsonb
  )
  from public.studioflow_websites w
  join public.studioflow_template_sections s
    on s.salon_id = w.owner_id and s.template_id = 'unisex_salon'
  where w.slug = lower(btrim(coalesce(p_slug, '')))
    and coalesce(w.content->'profile'->>'businessType', '') = 'unisex_salon'
    and (
      (w.published_at is not null and w.published_at <= pg_catalog.now())
      or w.owner_id = (select auth.uid())
    );
$function$;

-- Return only the public fields needed by the Tattoo Studio template.
-- This replaces the former SELECT to_jsonb(settings), which exposed every
-- field in ink_studio_settings to anonymous website visitors.
create or replace function public.get_template12_site(p_site_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, public
as $function$
declare
  result jsonb;
begin
  if p_site_id is null then
    return null;
  end if;

  if (select auth.uid()) is distinct from p_site_id
     and not exists (
       select 1 from public.studioflow_websites w
       where w.owner_id = p_site_id
         and w.published_at is not null and w.published_at <= pg_catalog.now()
         and w.content->'profile'->>'businessType' = 'tattoo_studio'
     ) then
    return null;
  end if;

  select jsonb_build_object(
    'site_id', p_site_id,
    'branches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',b.id,'site_id',b.site_id,'name',b.name,'city',b.city,
        'address',b.address,'phone',b.phone,'is_active',b.is_active,
        'operating_hours',b.operating_hours
      ) order by b.created_at,b.id)
      from public.branches b
      where b.site_id=p_site_id and b.is_active
    ),'[]'::jsonb),
    'settings', (
      select jsonb_build_object(
        'site_id', s.site_id,
        'template_key', s.template_key,
        'studio_name', s.studio_name,
        'tagline', s.tagline,
        'logo_url', s.logo_url,
        'brand_color', s.brand_color,
        'phone', s.phone,
        'whatsapp', s.whatsapp,
        'email', s.email,
        'address', s.address,
        'map_url', s.map_url,
        'timings', s.timings,
        'socials', s.socials,
        'deposit_amount', s.deposit_amount,
        'min_age', s.min_age,
        'hero_images', s.hero_images
      )
      from public.ink_studio_settings s
      where s.site_id = p_site_id
    ),
    'categories', coalesce((
      select jsonb_agg(to_jsonb(c) order by c.sort_order,c.name)
      from public.ink_categories c
      where c.site_id=p_site_id and c.is_active
    ),'[]'::jsonb),
    'artists', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.sort_order,a.name)
      from public.ink_artists a
      where a.site_id=p_site_id and a.is_active
    ),'[]'::jsonb),
    'portfolio', coalesce((
      select jsonb_agg(to_jsonb(p) order by p.is_featured desc,p.sort_order,p.created_at desc)
      from public.ink_portfolio p
      where p.site_id=p_site_id and p.is_published
    ),'[]'::jsonb),
    'pricing', coalesce((
      select jsonb_agg(to_jsonb(p) order by p.price)
      from public.ink_pricing_plans p
      where p.site_id=p_site_id and p.is_active
    ),'[]'::jsonb),
    'testimonials', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.sort_order,t.created_at desc)
      from public.ink_testimonials t
      where t.site_id=p_site_id and t.is_published
    ),'[]'::jsonb),
    'faqs', coalesce((
      select jsonb_agg(to_jsonb(f) order by f.sort_order)
      from public.ink_faqs f
      where f.site_id=p_site_id
    ),'[]'::jsonb),
    'aftercare', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.step_no)
      from public.ink_aftercare a
      where a.site_id=p_site_id
    ),'[]'::jsonb),
    'blog', coalesce((
      select jsonb_agg(to_jsonb(b) order by b.published_at desc nulls last)
      from public.ink_blog_posts b
      where b.site_id=p_site_id and b.is_published
    ),'[]'::jsonb)
  ) into result;

  if result->'settings' = 'null'::jsonb then
    return null;
  end if;
  return result;
end;
$function$;

-- Retain default duration of 60 minutes and prevent private/unpublished
-- tattoo studio schedules from being queried by arbitrary site UUID.
create or replace function public.get_available_slots(
  p_site_id uuid,
  p_artist_id uuid,
  p_date date,
  p_duration_min integer default 60
)
returns table(start_time time without time zone, end_time time without time zone)
language plpgsql
security definer
set search_path = pg_catalog, auth, public
as $function$
declare
  n bigint;
  v_branch uuid;
begin
  if not exists (
    select 1 from public.studioflow_websites w
    where w.owner_id=p_site_id
      and w.content->'profile'->>'businessType'='tattoo_studio'
      and (
        (w.published_at is not null and w.published_at <= pg_catalog.now())
        or w.owner_id=(select auth.uid())
      )
  ) then
    return;
  end if;

  select count(*) into n
  from public.branches b
  where b.site_id=p_site_id and b.is_active;

  if n > 1 then
    return;
  elsif n = 1 then
    select b.id into v_branch
    from public.branches b
    where b.site_id=p_site_id and b.is_active
    order by b.id limit 1;

    return query
    select * from public.get_branch_available_slots(
      p_site_id,p_artist_id,p_date,p_duration_min,v_branch
    );
  else
    return query
    select * from studioflow_ink_private.get_legacy_available_slots(
      p_site_id,p_artist_id,p_date,p_duration_min
    );
  end if;
end;
$function$;

-- Preserve all four existing optional booking arguments and enforce the
-- published site, site-owned category/artist and currently open slot.
create or replace function public.create_booking(
  p_site_id uuid,
  p_customer_name text,
  p_phone text,
  p_email text,
  p_category_id uuid,
  p_artist_id uuid,
  p_booking_date date,
  p_start_time time without time zone,
  p_customer_birth_date date,
  p_size_cm numeric default null,
  p_placement text default ''::text,
  p_description text default ''::text,
  p_reference_images text[] default '{}'::text[]
)
returns public.ink_bookings
language plpgsql
security definer
set search_path = pg_catalog, auth, public
as $function$
declare
  r public.ink_bookings;
  v_duration integer;
  v_phone_digits text;
  v_email text;
  v_today date := (pg_catalog.now() at time zone 'Asia/Kolkata')::date;
begin
  if p_site_id is null
     or not exists (
       select 1 from public.studioflow_websites w
       where w.owner_id=p_site_id
         and w.content->'profile'->>'businessType'='tattoo_studio'
         and (
           (w.published_at is not null and w.published_at <= pg_catalog.now())
           or w.owner_id=(select auth.uid())
         )
     )
     or not exists(select 1 from public.studioflow_accounts a where a.user_id=p_site_id) then
    raise exception 'Published tattoo studio website was not found' using errcode='P0002';
  end if;

  if char_length(btrim(coalesce(p_customer_name,''))) not between 2 and 120 then
    raise exception 'Enter a valid customer name' using errcode='22023';
  end if;
  v_phone_digits := regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
  if char_length(v_phone_digits) not between 7 and 15 then
    raise exception 'Enter a valid phone number' using errcode='22023';
  end if;
  v_email := lower(btrim(coalesce(p_email,'')));
  if v_email <> '' and (
    char_length(v_email)>254
    or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  ) then
    raise exception 'Enter a valid email address' using errcode='22023';
  end if;

  if p_booking_date is null or p_booking_date < v_today
     or p_booking_date > v_today+90 or p_start_time is null then
    raise exception 'Choose a valid booking date and time within the next 90 days' using errcode='22023';
  end if;

  select c.duration_min into v_duration
  from public.ink_categories c
  where c.id=p_category_id and c.site_id=p_site_id and c.is_active is true;
  if v_duration is null or v_duration not between 1 and 1440 then
    raise exception 'Selected service is unavailable' using errcode='22023';
  end if;

  if p_artist_id is null or not exists (
    select 1 from public.ink_artists a
    where a.id=p_artist_id and a.site_id=p_site_id and a.is_active is true
  ) then
    raise exception 'Selected artist is unavailable' using errcode='22023';
  end if;

  if not exists (
    select 1 from public.get_available_slots(p_site_id,p_artist_id,p_booking_date,v_duration) s
    where s.start_time=p_start_time
  ) then
    raise exception 'Selected time is no longer available. Please choose another slot' using errcode='22023';
  end if;

  if p_customer_birth_date is not null and p_customer_birth_date>v_today then
    raise exception 'Birth date cannot be in the future' using errcode='22023';
  end if;
  if p_size_cm is not null and p_size_cm<=0 then
    raise exception 'Size must be greater than zero' using errcode='22023';
  end if;
  if char_length(coalesce(p_placement,''))>200
     or char_length(coalesce(p_description,''))>3000
     or coalesce(cardinality(p_reference_images),0)>10
     or exists(
       select 1 from unnest(coalesce(p_reference_images,'{}'::text[])) i
       where i is null or btrim(i)='' or char_length(i)>2048
     ) then
    raise exception 'Booking details or reference images exceed allowed limits' using errcode='22023';
  end if;

  insert into public.ink_bookings(
    site_id,customer_id,customer_name,phone,email,category_id,artist_id,
    booking_date,start_time,customer_birth_date,size_cm,placement,
    description,reference_images,status,deposit_paid
  )
  values(
    p_site_id,(select auth.uid()),btrim(p_customer_name),btrim(p_phone),v_email,
    p_category_id,p_artist_id,p_booking_date,p_start_time,p_customer_birth_date,
    p_size_cm,btrim(coalesce(p_placement,'')),btrim(coalesce(p_description,'')),
    coalesce(p_reference_images,'{}'::text[]),'pending',false
  )
  returning * into r;
  return r;
end;
$function$;

create or replace function public.create_branch_booking(
  p_site_id uuid,
  p_branch_id uuid,
  p_customer_name text,
  p_phone text,
  p_email text,
  p_category_id uuid,
  p_artist_id uuid,
  p_booking_date date,
  p_start_time time without time zone,
  p_customer_birth_date date,
  p_size_cm numeric default null,
  p_placement text default ''::text,
  p_description text default ''::text,
  p_reference_images text[] default '{}'::text[]
)
returns public.ink_bookings
language plpgsql
security definer
set search_path = pg_catalog, auth, public
as $function$
declare
  r public.ink_bookings;
  v_duration integer;
  v_phone_digits text;
  v_email text;
  v_today date := (pg_catalog.now() at time zone 'Asia/Kolkata')::date;
begin
  if p_site_id is null or p_branch_id is null
     or not exists (
       select 1 from public.studioflow_websites w
       where w.owner_id=p_site_id
         and w.published_at is not null and w.published_at<=pg_catalog.now()
         and w.content->'profile'->>'businessType'='tattoo_studio'
     )
     or not exists(select 1 from public.studioflow_accounts a where a.user_id=p_site_id)
     or not exists(
       select 1 from public.branches b
       where b.id=p_branch_id and b.site_id=p_site_id and b.is_active is true
     ) then
    raise exception 'Published studio or selected branch was not found' using errcode='P0002';
  end if;

  if char_length(btrim(coalesce(p_customer_name,''))) not between 2 and 120 then
    raise exception 'Enter a valid customer name' using errcode='22023';
  end if;
  v_phone_digits := regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
  if char_length(v_phone_digits) not between 7 and 15 then
    raise exception 'Enter a valid phone number' using errcode='22023';
  end if;
  v_email := lower(btrim(coalesce(p_email,'')));
  if v_email <> '' and (
    char_length(v_email)>254
    or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  ) then
    raise exception 'Enter a valid email address' using errcode='22023';
  end if;

  if p_booking_date is null or p_booking_date<v_today
     or p_booking_date>v_today+90 or p_start_time is null then
    raise exception 'Choose a valid booking date and time within the next 90 days' using errcode='22023';
  end if;

  select c.duration_min into v_duration
  from public.ink_categories c
  where c.id=p_category_id and c.site_id=p_site_id and c.is_active is true;
  if v_duration is null or v_duration not between 1 and 1440 then
    raise exception 'Selected service is unavailable' using errcode='22023';
  end if;

  if p_artist_id is null or not exists(
    select 1 from public.ink_artists a
    where a.id=p_artist_id and a.site_id=p_site_id and a.is_active is true
  ) then
    raise exception 'Selected artist is unavailable' using errcode='22023';
  end if;

  if not exists (
    select 1 from public.get_branch_available_slots(
      p_site_id,p_artist_id,p_booking_date,v_duration,p_branch_id
    ) s where s.start_time=p_start_time
  ) then
    raise exception 'Selected time is no longer available. Please choose another slot' using errcode='22023';
  end if;

  if p_customer_birth_date is not null and p_customer_birth_date>v_today then
    raise exception 'Birth date cannot be in the future' using errcode='22023';
  end if;
  if p_size_cm is not null and p_size_cm<=0 then
    raise exception 'Size must be greater than zero' using errcode='22023';
  end if;
  if char_length(coalesce(p_placement,''))>200
     or char_length(coalesce(p_description,''))>3000
     or coalesce(cardinality(p_reference_images),0)>10
     or exists(
       select 1 from unnest(coalesce(p_reference_images,'{}'::text[])) i
       where i is null or btrim(i)='' or char_length(i)>2048
     ) then
    raise exception 'Booking details or reference images exceed allowed limits' using errcode='22023';
  end if;

  insert into public.ink_bookings(
    site_id,branch_id,customer_id,customer_name,phone,email,category_id,
    artist_id,booking_date,start_time,customer_birth_date,size_cm,placement,
    description,reference_images,status,deposit_paid
  )
  values(
    p_site_id,p_branch_id,(select auth.uid()),btrim(p_customer_name),btrim(p_phone),
    v_email,p_category_id,p_artist_id,p_booking_date,p_start_time,
    p_customer_birth_date,p_size_cm,btrim(coalesce(p_placement,'')),
    btrim(coalesce(p_description,'')),coalesce(p_reference_images,'{}'::text[]),
    'pending',false
  )
  returning * into r;
  return r;
end;
$function$;

-- Public tattoo enquiry: validate the published site and inputs; rate-limit IP
-- and individual studio. Service_role access remains for existing workers.
create or replace function public.submit_ink_enquiry(
  p_site_id uuid,p_name text,p_phone text,p_email text,p_message text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, auth, public
as $function$
declare
  new_id uuid;
  v_ip_bucket text;
  v_rate_count integer;
  v_phone_digits text := regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
  v_email text := lower(btrim(coalesce(p_email,'')));
begin
  if p_site_id is null or not exists (
    select 1 from public.studioflow_websites w
    where w.owner_id=p_site_id
      and w.content->'profile'->>'businessType'='tattoo_studio'
      and (
        (w.published_at is not null and w.published_at<=pg_catalog.now())
        or w.owner_id=(select auth.uid())
      )
  ) then
    raise exception 'Published tattoo studio was not found' using errcode='P0002';
  end if;

  if char_length(btrim(coalesce(p_name,''))) not between 2 and 120
     or char_length(v_phone_digits) not between 7 and 15
     or (v_email<>'' and (
       char_length(v_email)>254
       or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
     ))
     or char_length(btrim(coalesce(p_message,''))) not between 5 and 2000 then
    raise exception 'Enter a valid name, phone number and enquiry message' using errcode='22023';
  end if;

  v_ip_bucket := studioflow_ink_private.client_address_bucket();
  if v_ip_bucket is not null then
    v_rate_count := studioflow_ink_private.claim_enquiry_bucket('ink-ip:'||v_ip_bucket,600,5);
    if v_rate_count>5 then
      raise exception 'Too many enquiries from this connection. Please try again later' using errcode='22023';
    end if;
  end if;

  v_rate_count := studioflow_ink_private.claim_enquiry_bucket('ink-site:'||p_site_id::text,600,60);
  if v_rate_count>60 then
    raise exception 'This studio is receiving too many enquiries right now. Please try again later' using errcode='22023';
  end if;

  insert into public.ink_enquiries(site_id,name,phone,email,message)
  values(p_site_id,btrim(p_name),btrim(p_phone),v_email,btrim(p_message))
  returning id into new_id;
  return new_id;
end;
$function$;

-- Preserve all five optional defaults on the existing salon enquiry RPC.
-- It only accepts published salon website submissions (owner may preview).
create or replace function public.studioflow_ziya_submit_enquiry(
  p_slug text,
  p_name text,
  p_phone text,
  p_email text default ''::text,
  p_service_id text default ''::text,
  p_service_name text default ''::text,
  p_message text default ''::text,
  p_preferred_date date default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, public
as $function$
declare
  v_site public.studioflow_websites;
  v_ip_bucket text;
  v_rate_count integer;
  v_enquiry_id uuid;
  v_phone_digits text := regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
  v_email text := lower(btrim(coalesce(p_email,'')));
  v_today date := (pg_catalog.now() at time zone 'Asia/Kolkata')::date;
begin
  select * into v_site from public.studioflow_websites
  where slug=lower(btrim(coalesce(p_slug,''))) limit 1;

  if v_site.owner_id is null
     or not (
       (v_site.published_at is not null and v_site.published_at<=pg_catalog.now())
       or v_site.owner_id=(select auth.uid())
     )
     or not exists (
       select 1 from public.studioflow_accounts a
       where a.user_id=v_site.owner_id
         and coalesce(a.draft->'profile'->>'businessType','')='hair_salon'
     ) then
    raise exception 'Published salon website was not found or is not connected to a salon account' using errcode='P0002';
  end if;

  if char_length(btrim(coalesce(p_name,''))) not between 2 and 120
     or char_length(v_phone_digits) not between 7 and 15
     or (v_email<>'' and (
       char_length(v_email)>254
       or position('@' in v_email)<=1
       or position('.' in split_part(v_email,'@',2))<=1
     ))
     or char_length(btrim(coalesce(p_message,''))) not between 5 and 2000
     or char_length(coalesce(p_service_id,''))>120
     or char_length(coalesce(p_service_name,''))>160 then
    raise exception 'Enter a valid name, phone number and enquiry message' using errcode='22023';
  end if;

  if p_preferred_date is not null
     and p_preferred_date not between v_today and v_today+120 then
    raise exception 'Preferred date must be within the next 120 days' using errcode='22023';
  end if;

  v_ip_bucket := studioflow_ink_private.client_address_bucket();
  if v_ip_bucket is not null then
    v_rate_count := studioflow_ink_private.claim_enquiry_bucket('salon-ip:'||v_ip_bucket,600,5);
    if v_rate_count>5 then
      raise exception 'Too many enquiries from this connection. Please try again later' using errcode='22023';
    end if;
  end if;

  v_rate_count := studioflow_ink_private.claim_enquiry_bucket('salon-site:'||v_site.owner_id::text,600,60);
  if v_rate_count>60 then
    raise exception 'This salon is receiving too many enquiries right now. Please try again later' using errcode='22023';
  end if;

  insert into public.studioflow_enquiries(
    salon_id,name,phone,email,service_id,service_name,message,
    preferred_date,status,source
  )
  values(
    v_site.owner_id,btrim(p_name),btrim(p_phone),v_email,
    btrim(coalesce(p_service_id,'')),btrim(coalesce(p_service_name,'')),
    btrim(p_message),p_preferred_date,'new','website'
  )
  returning id into v_enquiry_id;
  return jsonb_build_object('id',v_enquiry_id);
end;
$function$;

-- The public website endpoint no longer exposes private loyalty settings or
-- reward definitions. Customer response remains limited to auth.uid()'s own
-- wallet/vouchers; salon owner/admin reads the full data through admin RPCs.
create or replace function public.studioflow_ziya_public_offers_and_loyalty(p_slug text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, public
as $function$
declare
  v_site public.studioflow_websites;
  v_payload jsonb;
begin
  select * into v_site from public.studioflow_websites
  where slug=lower(btrim(coalesce(p_slug,''))) limit 1;

  if v_site.owner_id is null
     or not (
       (v_site.published_at is not null and v_site.published_at<=pg_catalog.now())
       or v_site.owner_id=(select auth.uid())
     ) then
    return jsonb_build_object('found',false);
  end if;

  v_payload := studioflow_private.ziya_public_offers_and_loyalty(p_slug);
  if v_payload is null or coalesce(v_payload->>'found','false')<>'true' then
    return coalesce(v_payload,jsonb_build_object('found',false));
  end if;

  return (v_payload-'loyalty')
    || jsonb_build_object('loyalty',jsonb_build_object('settings',null,'rewards','[]'::jsonb));
end;
$function$;

-- Only published-site and owner-preview GSTIN values can be returned.
create or replace function public.studioflow_customer_catalog_gstins(p_slugs text[])
returns jsonb
language sql
security definer
set search_path = pg_catalog, auth, public
as $function$
  select coalesce(jsonb_object_agg(w.slug,upper(btrim(bp.gstin))),'{}'::jsonb)
  from public.studioflow_websites w
  join studioflow_commercial.billing_profiles bp on bp.owner_id=w.owner_id
  where w.slug=any(coalesce(p_slugs,array[]::text[]))
    and (
      (w.published_at is not null and w.published_at<=pg_catalog.now())
      or w.owner_id=(select auth.uid())
    )
    and nullif(btrim(bp.gstin),'') is not null
    and upper(btrim(bp.gstin)) ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$';
$function$;

-- Secure get_template12_site_by_slug and supporting functions via a fixed
-- search_path with pg_catalog and auth before public.
alter function public.get_template12_site(uuid) set search_path = pg_catalog, auth, public;
alter function public.get_template12_site_by_slug(text) set search_path = pg_catalog, auth, public;
alter function public.af_is_owner(uuid) set search_path = pg_catalog, public;
alter function public.af_reset_demo_offers(uuid) set search_path = pg_catalog, public;
alter function public.af_seed_demo(uuid) set search_path = pg_catalog, public;
alter function public.af_site_public(uuid) set search_path = pg_catalog, public;
alter function public.nexora_customer_booking_options(uuid, uuid[], date, uuid) set search_path = pg_catalog, auth, public;
alter function public.submit_growth_partner_application(text, text, text, text) set search_path = pg_catalog, auth, public;
alter function public.sync_owner_contact(jsonb) set search_path = pg_catalog, auth, public;
alter function public.sync_owner_template_catalogue() set search_path = pg_catalog, public;
alter function public.update_my_onboarding_progress(text) set search_path = pg_catalog, auth, public;
alter function public.validate_growth_referral_code(text) set search_path = pg_catalog, public;
alter function public.wa_booking_event() set search_path = pg_catalog, public;
alter function public.wa_capture() set search_path = pg_catalog, public;
alter function public.wa_claim() set search_path = pg_catalog, public;
alter function public.wa_ledger() set search_path = pg_catalog, public;
alter function public.wa_schedule() set search_path = pg_catalog, public;
alter function public.wa_seed() set search_path = pg_catalog, public;

-- Remove implicit PUBLIC EXECUTE from every SECURITY DEFINER function in
-- public. Explicit grants to anon/authenticated/service_role remain as-is.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as signature
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prosecdef
  loop
    execute format('revoke execute on function %s from public', f.signature);
  end loop;
end $$;

alter default privileges for role postgres in schema public
  revoke execute on functions from public;

-- Internal helper and trigger RPCs are not client endpoints.
revoke execute on function public.af_site_public(uuid) from anon, authenticated;
revoke execute on function public.studioflow_check_rest_session() from anon;
revoke execute on function public.sync_owner_template_catalogue() from anon, authenticated, service_role;
revoke execute on function public.wa_booking_event() from anon, authenticated, service_role;
revoke execute on function public.wa_capture() from anon, authenticated, service_role;
revoke execute on function public.wa_ledger() from anon, authenticated, service_role;
revoke execute on function public.wa_schedule() from anon, authenticated, service_role;
revoke execute on function public.wa_seed() from anon, authenticated, service_role;

commit;
