-- Reconcile shared objects that were manually introduced in the live
-- StudioFlow schema but were not represented in the timestamped repository history.
-- Definitions below were inspected against production PostgreSQL 17 catalogs.
-- This migration is schema-only: it copies no production rows or credentials.
begin;

-- Manual lifecycle columns on shared catalogue and growth-partner tables.
alter table if exists public.growth_partners
  add column if not exists banned_at timestamptz,
  add column if not exists ban_reason text,
  add column if not exists deleted_by uuid,
  add column if not exists deleted_at timestamptz;

alter table if exists public.salons
  add column if not exists deleted_at timestamptz;

alter table if exists public.salon_services
  add column if not exists is_active boolean not null default true,
  add column if not exists is_bookable_online boolean not null default true,
  add column if not exists is_featured boolean not null default false,
  add column if not exists price_paise bigint,
  add column if not exists short_description text,
  add column if not exists status text not null default 'active';

alter table if exists public.services
  add column if not exists price_paise bigint,
  add column if not exists is_active boolean default false,
  add column if not exists is_bookable_online boolean default false,
  add column if not exists is_featured boolean default false,
  add column if not exists display_order integer,
  add column if not exists image_url text;

do $constraints$
begin
  if to_regclass('public.salon_services') is not null then
    if not exists (select 1 from pg_constraint where conrelid='public.salon_services'::regclass and conname='salon_services_price_paise_check') then
      alter table public.salon_services add constraint salon_services_price_paise_check check (price_paise is null or price_paise >= 0) not valid;
    end if;
    if not exists (select 1 from pg_constraint where conrelid='public.salon_services'::regclass and conname='salon_services_status_check') then
      alter table public.salon_services add constraint salon_services_status_check check (status = any(array['active','inactive','archived']::text[])) not valid;
    end if;
  end if;
end;
$constraints$;

-- Customer preferences: direct access is limited to the signed-in customer row.
create table if not exists public.studioflow_customer_preferences (
  customer_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  theme text not null default 'light' check (theme = any(array['light','dark']::text[])),
  language text not null default 'en' check (language = any(array['en','hi']::text[])),
  updated_at timestamptz not null default now(),
  notifications_enabled boolean not null default true
);
-- Reconcile defaults/constraints/indexes even when these tables were manually
-- created before the migration ledger was restored.
alter table public.studioflow_customer_preferences
  alter column customer_id set default auth.uid();
do $preferences_constraints$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.studioflow_customer_preferences'::regclass
      and conname='studioflow_customer_preferences_theme_check'
  ) then
    alter table public.studioflow_customer_preferences
      add constraint studioflow_customer_preferences_theme_check
      check (theme = any(array['light','dark']::text[]));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.studioflow_customer_preferences'::regclass
      and conname='studioflow_customer_preferences_language_check'
  ) then
    alter table public.studioflow_customer_preferences
      add constraint studioflow_customer_preferences_language_check
      check (language = any(array['en','hi']::text[]));
  end if;
end
$preferences_constraints$;

create index if not exists studioflow_customer_reward_claims_customer_owner
  on public.studioflow_customer_reward_claims(customer_id, owner_id, created_at desc);
create index if not exists studioflow_customer_reward_claims_owner
  on public.studioflow_customer_reward_claims(owner_id, created_at desc);
create unique index if not exists studioflow_payment_orders_payment_link_id_uidx
  on public.studioflow_payment_orders(payment_link_id)
  where payment_link_id is not null;

alter table public.studioflow_customer_preferences enable row level security;
revoke all on table public.studioflow_customer_preferences from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.studioflow_customer_preferences to authenticated;
grant all on table public.studioflow_customer_preferences to service_role;
drop policy if exists customer_preferences_read on public.studioflow_customer_preferences;
create policy customer_preferences_read on public.studioflow_customer_preferences
  for select to authenticated using ((select auth.uid()) = customer_id);
drop policy if exists customer_preferences_insert on public.studioflow_customer_preferences;
create policy customer_preferences_insert on public.studioflow_customer_preferences
  for insert to authenticated with check ((select auth.uid()) = customer_id);
drop policy if exists customer_preferences_update on public.studioflow_customer_preferences;
create policy customer_preferences_update on public.studioflow_customer_preferences
  for update to authenticated using ((select auth.uid()) = customer_id)
  with check ((select auth.uid()) = customer_id);
drop policy if exists customer_preferences_delete on public.studioflow_customer_preferences;
create policy customer_preferences_delete on public.studioflow_customer_preferences
  for delete to authenticated using ((select auth.uid()) = customer_id);

-- Customer reward redemptions are tenant-owned, idempotent and read-only to participants.
create table if not exists public.studioflow_customer_reward_claims (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users(id),
  owner_id uuid not null references public.studioflow_accounts(user_id),
  reward_id text not null,
  reward_title text not null,
  reward_terms jsonb not null,
  points_spent integer not null check (points_spent > 0),
  coupon_code text not null unique,
  request_id uuid not null,
  status text not null default 'active' check (status = any(array['active','used']::text[])),
  created_at timestamptz not null default now(),
  used_at timestamptz,
  constraint studioflow_customer_reward_claims_customer_id_request_id_key unique (customer_id,request_id)
);
alter table public.studioflow_customer_reward_claims enable row level security;
revoke all on table public.studioflow_customer_reward_claims from public, anon, authenticated, service_role;
grant select on table public.studioflow_customer_reward_claims to authenticated;
grant all on table public.studioflow_customer_reward_claims to service_role;
drop policy if exists reward_claim_participants on public.studioflow_customer_reward_claims;
create policy reward_claim_participants on public.studioflow_customer_reward_claims
  for select to authenticated
  using ((select auth.uid()) = customer_id or (select auth.uid()) = owner_id);

create or replace function studioflow_private.mens_points(p_owner uuid, p_customer uuid)
returns integer language sql stable security definer set search_path to ''
as $function$
  select greatest(
    0,
    coalesce((
      select sum((b.payload->>'mensPointsEarned')::numeric)
      from public.studioflow_bookings b
      where b.owner_id=p_owner
        and b.customer_id=p_customer
        and b.status='completed'
        and b.payload->>'paymentStatus'='paid_full'
        and (b.payload->>'amountPaid')::numeric >= (b.payload->>'servicePrice')::numeric
    ),0)
    - coalesce((
      select sum(points_spent) from public.studioflow_customer_reward_claims
      where owner_id=p_owner and customer_id=p_customer
    ),0)
  )::integer
$function$;

create or replace function studioflow_private.mens_reward_guard()
returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if exists (
    select 1 from public.studioflow_websites w
    where w.owner_id=new.owner_id
      and w.content->'profile'->>'businessType'='mens_hair_studio'
  ) then
    perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text||new.customer_id::text,15));
    if new.points_spent > studioflow_private.mens_points(new.owner_id,new.customer_id) then
      raise exception 'Insufficient paid completed booking points';
    end if;
  end if;
  return new;
end
$function$;

revoke all on function studioflow_private.mens_points(uuid,uuid) from public, anon, authenticated, service_role;
revoke all on function studioflow_private.mens_reward_guard() from public, anon, authenticated, service_role;

drop trigger if exists template15_mens_reward_guard on public.studioflow_customer_reward_claims;
create trigger template15_mens_reward_guard
  before insert on public.studioflow_customer_reward_claims
  for each row execute function studioflow_private.mens_reward_guard();

-- Historical private backup: no Data API access for anon/authenticated.
create table if not exists public.studioflow_templates_backup_20261106 (
  id text,
  title text,
  config jsonb,
  active boolean,
  updated_at timestamptz
);
alter table public.studioflow_templates_backup_20261106 enable row level security;
revoke all on table public.studioflow_templates_backup_20261106 from public, anon, authenticated, service_role;
grant all on table public.studioflow_templates_backup_20261106 to service_role;
drop policy if exists studioflow_templates_backup_service_role_only on public.studioflow_templates_backup_20261106;
create policy studioflow_templates_backup_service_role_only on public.studioflow_templates_backup_20261106
  for all to service_role using (true) with check (true);

-- Existing booking payment-order ledger. No new payment ledger is introduced.
create table if not exists public.studioflow_payment_orders (
  booking_id uuid primary key references public.studioflow_bookings(id),
  order_id text not null unique,
  payment_id text unique,
  amount_paise bigint not null check (amount_paise > 0),
  currency text not null default 'INR' check (currency = 'INR'),
  status text not null default 'created'
    check (status = any(array['created','captured','refund_required','refunding','refunded','refund_failed']::text[])),
  created_at timestamptz not null default now(),
  verified_at timestamptz,
  payment_link_id text,
  payment_link_url text,
  payment_link_status text check (payment_link_status is null or payment_link_status = any(array['created','partially_paid','paid','expired','cancelled']::text[])),
  refund_id text,
  refund_status text check (refund_status is null or refund_status = any(array['required','pending','partial','processed','failed']::text[])),
  refund_error text,
  refunded_at timestamptz,
  last_payment_failed_at timestamptz,
  last_payment_error_code text,
  last_payment_error text,
  refunded_amount_paise bigint not null default 0,
  constraint studioflow_payment_orders_refunded_amount_check check (refunded_amount_paise >= 0 and refunded_amount_paise <= amount_paise),
  refund_attempts integer not null default 0 check (refund_attempts >= 0),
  refund_claimed_at timestamptz,
  refund_amount_paise bigint,
  refund_idempotency_key text
);
alter table public.studioflow_payment_orders
  add column if not exists payment_link_id text,
  add column if not exists payment_link_url text,
  add column if not exists payment_link_status text,
  add column if not exists refund_id text,
  add column if not exists refund_status text,
  add column if not exists refund_error text,
  add column if not exists refunded_at timestamptz,
  add column if not exists last_payment_failed_at timestamptz,
  add column if not exists last_payment_error_code text,
  add column if not exists last_payment_error text,
  add column if not exists refunded_amount_paise bigint not null default 0,
  add column if not exists refund_attempts integer not null default 0,
  add column if not exists refund_claimed_at timestamptz,
  add column if not exists refund_amount_paise bigint,
  add column if not exists refund_idempotency_key text;
alter table public.studioflow_payment_orders enable row level security;
revoke all on table public.studioflow_payment_orders from public, anon, authenticated, service_role;
grant all on table public.studioflow_payment_orders to service_role;
drop policy if exists studioflow_payment_orders_deny_clients on public.studioflow_payment_orders;
create policy studioflow_payment_orders_deny_clients on public.studioflow_payment_orders
  for all to anon, authenticated using (false) with check (false);
do $payment_mfa_policy$
begin
  if to_regprocedure('studioflow_private.mfa_session_allowed()') is not null then
    drop policy if exists studioflow_verified_mfa on public.studioflow_payment_orders;
    create policy studioflow_verified_mfa on public.studioflow_payment_orders
      for all to authenticated
      using ((select studioflow_private.mfa_session_allowed()))
      with check ((select studioflow_private.mfa_session_allowed()));
  end if;
end;
$payment_mfa_policy$;

-- Deterministic, tenant-salted IDs and the previously deployed owner workspace writer.
create or replace function public.nexora_catalog_uuid(p_salon_id uuid, p_kind text, p_raw text)
returns uuid language plpgsql immutable strict set search_path to 'pg_catalog'
as $function$
declare
  trimmed text := btrim(p_raw);
  hash text;
begin
  if trimmed ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    return lower(trimmed)::uuid;
  end if;
  hash := md5(p_salon_id::text || ':' || p_kind || ':' || coalesce(nullif(trimmed, ''), 'item'));
  return (
    substr(hash, 1, 8) || '-' ||
    substr(hash, 9, 4) || '-4' ||
    substr(hash, 14, 3) || '-a' ||
    substr(hash, 18, 3) || '-' ||
    substr(hash, 21, 12)
  )::uuid;
end;
$function$;

CREATE OR REPLACE FUNCTION public.nexora_save_owner_workspace(p_state jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
 SET row_security TO 'off'
AS $function$
declare
  actor uuid := auth.uid();
  owned uuid[];
  target uuid;
  profile jsonb := coalesce(p_state->'profile', '{}'::jsonb);
  public_profile jsonb;
  raw_slug text;
  slug_val text;
  item jsonb;
  schedule jsonb;
  local_id uuid;
  svc_id uuid;
  keep_services uuid[] := array[]::uuid[];
  keep_staff uuid[] := array[]::uuid[];
  idx integer := 0;
  day_index integer;
  price_rupees numeric;
  duration_mins integer;
  changed integer;
  vid text;
  vtag text;
  url text;
  videos jsonb := '[]'::jsonb;
  gallery jsonb := '[]'::jsonb;
  lookbook jsonb := '[]'::jsonb;
  reviews jsonb := '[]'::jsonb;
  shorts_n integer := 0;
  showcase_n integer := 0;
  rating_n integer;
  owner_name text;
begin
  if actor is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if p_state is null or jsonb_typeof(p_state) <> 'object' or jsonb_typeof(profile) <> 'object' then
    raise exception 'Invalid workspace payload' using errcode = '22023';
  end if;
  if octet_length(p_state::text) > 10000000 or octet_length(profile::text) > 6000000 then
    raise exception 'Website content is too large; use smaller images' using errcode = '22023';
  end if;
  if nullif(btrim(profile->>'ownerId'), '') is not null and btrim(profile->>'ownerId') <> actor::text then
    raise exception 'Cross-account profile write rejected' using errcode = '42501';
  end if;

  -- Query s.id from public.salons (avoids 42703 on scalar set-returning nexora_owner_salon_ids())
  select array_agg(s.id order by s.id)
  into owned
  from public.salons s
  where s.id in (select public.nexora_owner_salon_ids());

  if coalesce(array_length(owned, 1), 0) = 1 then
    target := owned[1];
  elsif coalesce(array_length(owned, 1), 0) > 1
    and nullif(btrim(p_state->>'salonId'), '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    and (nullif(btrim(p_state->>'salonId'), '')::uuid = any(owned)) then
    target := nullif(btrim(p_state->>'salonId'), '')::uuid;
  elsif coalesce(array_length(owned, 1), 0) > 1 then
    select s.id
    into target
    from public.salons s
    where s.id = any(owned)
      and lower(coalesce(s.slug, '')) = lower(btrim(coalesce(profile->>'subdomain', '')))
    order by s.id
    limit 1;
    if target is null then
      target := owned[1];
    end if;
  end if;

  if target is null and to_regprocedure('public.owner_workspace_pick_salon()') is not null then
    execute 'select (public.owner_workspace_pick_salon() ->> ''salon_id'')::uuid' into target;
  end if;

  if (target is null or target not in (select public.nexora_owner_salon_ids()))
     and to_regprocedure('public.ensure_owner_workspace()') is not null then
    execute 'select (public.ensure_owner_workspace() ->> ''salon_id'')::uuid' into target;
  end if;

  if target is null then
    raise exception 'Select a salon owned by this account' using errcode = '42501';
  end if;

  for url in select coalesce(btrim(value), '') from unnest(array[
    profile->>'ownerPhotoUrl',
    profile->>'socialShareImageUrl',
    profile->>'customFaviconUrl',
    profile->>'coverImageUrl',
    profile->>'logoUrl'
  ]) as value loop
    if not public.nexora_website_image_url(url) then
      raise exception 'Invalid profile image URL' using errcode = '22023';
    end if;
  end loop;

  if coalesce(btrim(profile->>'faviconColor'), '') <> '' and btrim(profile->>'faviconColor') !~ '^#[0-9A-Fa-f]{3,8}$' then
    raise exception 'Invalid favicon color' using errcode = '22023';
  end if;

  for url in select coalesce(btrim(value), '') from unnest(array[
    profile->>'primaryColor',
    profile->>'secondaryColor',
    profile->>'customAccentColor',
    profile->>'backgroundColor'
  ]) as value loop
    if url <> '' and url !~ '^#[0-9A-Fa-f]{3,8}$' then
      raise exception 'Invalid brand color' using errcode = '22023';
    end if;
  end loop;

  if coalesce(btrim(profile->>'faviconLetter'), '') <> '' and char_length(btrim(profile->>'faviconLetter')) > 2 then
    raise exception 'Invalid favicon letter' using errcode = '22023';
  end if;
  if length(coalesce(profile->>'ownerBio', '')) > 2000
    or length(coalesce(profile->>'about', '')) > 4000
    or length(coalesce(profile->>'seoTitle', '')) > 120
    or length(coalesce(profile->>'seoDescription', '')) > 320
    or length(coalesce(profile->>'seoKeywords', '')) > 500 then
    raise exception 'Website text exceeds allowed length' using errcode = '22023';
  end if;

  if jsonb_typeof(profile->'socialVideos') = 'array' then
    for item in select value from jsonb_array_elements(profile->'socialVideos') loop
      vid := public.nexora_website_youtube_id(coalesce(nullif(btrim(item->>'youtubeUrl'), ''), item->>'videoId'));
      if vid is null then
        raise exception 'Use a valid YouTube link' using errcode = '22023';
      end if;
      if coalesce(btrim(item->>'title'), '') = '' or length(btrim(item->>'title')) > 200 or length(coalesce(item->>'description', '')) > 2000 then
        raise exception 'Invalid YouTube video details' using errcode = '22023';
      end if;
      vtag := case when upper(coalesce(item->>'categoryTag', '')) in ('SHORT', 'SHOWCASE', 'LONG') then upper(item->>'categoryTag') else 'SHORT' end;
      if vtag = 'SHORT' then shorts_n := shorts_n + 1; else showcase_n := showcase_n + 1; end if;
      if shorts_n > 14 or showcase_n > 14 then
        raise exception 'Video limit exceeded' using errcode = '22023';
      end if;
      videos := videos || jsonb_build_array(jsonb_build_object(
        'id', coalesce(nullif(btrim(item->>'id'), ''), 'yt-' || vid),
        'videoId', vid,
        'youtubeUrl', case when vtag = 'SHORT' then 'https://www.youtube.com/shorts/' || vid else 'https://www.youtube.com/watch?v=' || vid end,
        'title', btrim(item->>'title'),
        'description', left(coalesce(btrim(item->>'description'), ''), 2000),
        'categoryTag', vtag,
        'thumbnailUrl', 'https://i.ytimg.com/vi/' || vid || '/hqdefault.jpg',
        'isDemo', coalesce((item->>'isDemo')::boolean, false),
        'isOwnerVideo', not coalesce((item->>'isDemo')::boolean, false)
      ));
    end loop;
  end if;

  if jsonb_typeof(profile->'gallery') = 'array' then
    for item in select value from jsonb_array_elements(profile->'gallery') limit 100 loop
      url := coalesce(btrim(item->>'url'), '');
      if url = '' then continue; end if;
      if not public.nexora_website_image_url(url) then
        raise exception 'Invalid gallery image' using errcode = '22023';
      end if;
      gallery := gallery || jsonb_build_array(jsonb_build_object(
        'id', coalesce(nullif(btrim(item->>'id'), ''), md5(url)),
        'url', url,
        'title', left(coalesce(btrim(item->>'title'), ''), 120),
        'tag', left(coalesce(btrim(item->>'tag'), ''), 60)
      ));
    end loop;
  end if;

  if jsonb_typeof(profile->'lookbookPhotos') = 'array' then
    for item in select value from jsonb_array_elements(profile->'lookbookPhotos') limit 100 loop
      url := coalesce(btrim(item->>'url'), '');
      if url = '' then continue; end if;
      if not public.nexora_website_image_url(url) then
        raise exception 'Invalid lookbook image' using errcode = '22023';
      end if;
      lookbook := lookbook || jsonb_build_array(jsonb_build_object(
        'id', coalesce(nullif(btrim(item->>'id'), ''), md5(url)),
        'url', url,
        'title', left(coalesce(btrim(item->>'title'), ''), 120),
        'tag', left(coalesce(btrim(item->>'tag'), ''), 60)
      ));
    end loop;
  end if;

  if jsonb_typeof(profile->'testimonials') = 'array' then
    for item in select value from jsonb_array_elements(profile->'testimonials') limit 50 loop
      if coalesce(btrim(item->>'name'), '') = '' or coalesce(btrim(item->>'comment'), '') = '' then
        raise exception 'Invalid testimonial' using errcode = '22023';
      end if;
      rating_n := greatest(1, least(5, coalesce((item->>'rating')::integer, 5)));
      reviews := reviews || jsonb_build_array(
        (item - 'name' - 'comment' - 'rating') || jsonb_build_object(
          'id', coalesce(nullif(btrim(item->>'id'), ''), md5((item->>'name') || (item->>'comment'))),
          'name', left(btrim(item->>'name'), 120),
          'comment', left(btrim(item->>'comment'), 1000),
          'rating', rating_n
        )
      );
    end loop;
  end if;

  perform public.sync_owner_contact(profile - 'avatar_url' - 'photo_url');
  select nullif(btrim(full_name), '') into owner_name from public.profiles where id = actor;
  profile := jsonb_set(profile, '{ownerId}', to_jsonb(actor::text), true);
  if owner_name is not null then
    profile := jsonb_set(profile, '{ownerName}', to_jsonb(owner_name), true);
  end if;
  if jsonb_typeof(profile->'socialVideos') = 'array' then profile := jsonb_set(profile, '{socialVideos}', videos, true); end if;
  if jsonb_typeof(profile->'gallery') = 'array' then profile := jsonb_set(profile, '{gallery}', gallery, true); end if;
  if jsonb_typeof(profile->'lookbookPhotos') = 'array' then profile := jsonb_set(profile, '{lookbookPhotos}', lookbook, true); end if;
  if jsonb_typeof(profile->'testimonials') = 'array' then profile := jsonb_set(profile, '{testimonials}', reviews, true); end if;

  raw_slug := lower(coalesce(nullif(btrim(profile->>'subdomain'), ''), ''));
  slug_val := nullif(btrim(regexp_replace(raw_slug, '[^a-z0-9-]+', '-', 'g'), '-'), '');
  if raw_slug <> '' and (slug_val is null or slug_val <> raw_slug) then
    raise exception 'Invalid website subdomain' using errcode = '22023';
  end if;
  if slug_val is not null and exists (select 1 from public.salons s where s.slug = slug_val and s.id <> target) then
    raise exception 'Subdomain already in use' using errcode = '23505';
  end if;

  public_profile := profile - 'ownerId' - 'dob' - 'dateOfBirth' - 'gender' - 'pan' - 'aadhaar' - 'kyc' - 'bankAccount' - 'upiId';

  update public.salons s set
    name = coalesce(nullif(btrim(profile->>'businessName'), ''), s.name),
    slug = coalesce(slug_val, s.slug),
    subdomain = coalesce(slug_val, s.subdomain),
    description = case when profile ? 'about' then nullif(btrim(profile->>'about'), '') else s.description end,
    business_type = coalesce(nullif(btrim(profile->>'businessType'), ''), s.business_type),
    tagline = case when profile ? 'tagline' then nullif(btrim(profile->>'tagline'), '') else s.tagline end,
    about = case when profile ? 'about' then nullif(btrim(profile->>'about'), '') else s.about end,
    phone = case when profile ? 'phone' then nullif(btrim(profile->>'phone'), '') else s.phone end,
    mobile = case when profile ? 'phone' then nullif(btrim(profile->>'phone'), '') else s.mobile end,
    whatsapp = case when profile ? 'whatsapp' then nullif(btrim(profile->>'whatsapp'), '') else s.whatsapp end,
    email = case when profile ? 'email' then nullif(btrim(profile->>'email'), '') else s.email end,
    address = case when profile ? 'address' then nullif(btrim(profile->>'address'), '') else s.address end,
    area = case when profile ? 'areaLocality' then nullif(btrim(profile->>'areaLocality'), '') else s.area end,
    city = case when profile ? 'city' then nullif(btrim(profile->>'city'), '') else s.city end,
    pincode = case when profile ? 'postalCode' then nullif(btrim(profile->>'postalCode'), '') else s.pincode end,
    logo_url = case when profile ? 'logoUrl' then nullif(btrim(profile->>'logoUrl'), '') else s.logo_url end,
    cover_image_url = case when profile ? 'coverImageUrl' then nullif(btrim(profile->>'coverImageUrl'), '') else s.cover_image_url end,
    primary_color = case when profile ? 'primaryColor' or profile ? 'customAccentColor' then coalesce(nullif(btrim(profile->>'primaryColor'), ''), nullif(btrim(profile->>'customAccentColor'), '')) else s.primary_color end,
    accent_color = case when profile ? 'secondaryColor' or profile ? 'customAccentColor' then coalesce(nullif(btrim(profile->>'secondaryColor'), ''), nullif(btrim(profile->>'customAccentColor'), '')) else s.accent_color end,
    theme_key = case when profile ? 'themePreset' then nullif(btrim(profile->>'themePreset'), '') else s.theme_key end,
    template_key = coalesce(nullif(btrim(p_state->>'selectedTemplateId'), ''), nullif(btrim(profile->>'businessType'), ''), s.template_key),
    custom_domain = case when profile ? 'customDomain' then nullif(lower(btrim(profile->>'customDomain')), '') else s.custom_domain end,
    data = coalesce(s.data, '{}'::jsonb) || jsonb_build_object(
      'editor_profile', public_profile,
      'editor_services', coalesce(p_state->'services', '[]'::jsonb),
      'selected_template_id', coalesce(p_state->'selectedTemplateId', to_jsonb(profile->>'businessType'))
    ),
    updated_at = now()
  where s.id = target;

  if to_regclass('public.salon_hours') is not null then
    insert into public.salon_hours (salon_id, day_of_week, opens_at, closes_at, is_closed)
    select target, d, '09:00'::time, '21:00'::time, false
    from generate_series(0, 6) as d
    on conflict (salon_id, day_of_week) do nothing;
  end if;

  if jsonb_typeof(p_state->'services') = 'array' then
    for item in select value from jsonb_array_elements(p_state->'services') loop
      if coalesce(btrim(item->>'name'), '') = '' then
        raise exception 'Service name is required' using errcode = '22023';
      end if;
      price_rupees := (item->>'price')::numeric;
      duration_mins := (item->>'durationMinutes')::integer;
      if price_rupees is null or price_rupees < 0 or duration_mins is null or duration_mins <= 0 then
        raise exception 'Invalid service price or duration' using errcode = '22023';
      end if;
      if not public.nexora_website_image_url(coalesce(btrim(item->>'imageUrl'), '')) then
        raise exception 'Invalid service image URL' using errcode = '22023';
      end if;
      local_id := public.nexora_catalog_uuid(target, 'service', coalesce(item->>'id', item->>'name'));
      keep_services := array_append(keep_services, local_id);
      insert into public.services (
        id, salon_id, owner_id, name, category, description, duration_minutes,
        price, price_paise, icon, image_url, popular, is_active, is_bookable_online, is_featured, display_order
      )
      values (
        local_id, target, actor, btrim(item->>'name'),
        coalesce(nullif(btrim(item->>'category'), ''), 'General'),
        item->>'description', duration_mins, price_rupees,
        round(price_rupees * 100)::bigint, item->>'icon', item->>'imageUrl',
        coalesce((item->>'popular')::boolean, false), true, true,
        coalesce((item->>'popular')::boolean, false), idx
      )
      on conflict (id) do update set
        name = excluded.name,
        category = excluded.category,
        description = excluded.description,
        duration_minutes = excluded.duration_minutes,
        price = excluded.price,
        price_paise = excluded.price_paise,
        icon = excluded.icon,
        image_url = excluded.image_url,
        popular = excluded.popular,
        is_active = true,
        is_bookable_online = true,
        is_featured = excluded.is_featured,
        display_order = excluded.display_order,
        updated_at = now()
      where public.services.salon_id = target;
      get diagnostics changed = row_count;
      if changed <> 1 then
        raise exception 'Cross-tenant service write rejected' using errcode = '42501';
      end if;
      idx := idx + 1;
    end loop;

    update public.services
    set is_active = false, is_bookable_online = false, updated_at = now()
    where salon_id = target
      and not (id = any(keep_services));
  end if;

  if jsonb_typeof(p_state->'stylists') = 'array' then
    for item in select value from jsonb_array_elements(p_state->'stylists') loop
      if coalesce(btrim(item->>'name'), '') = '' then
        continue; -- Unnamed staff remains in owner_editor_state as a draft.
      end if;
      if not public.nexora_website_image_url(coalesce(btrim(item->>'avatarUrl'), '')) then
        raise exception 'Invalid staff image URL' using errcode = '22023';
      end if;
      local_id := public.nexora_catalog_uuid(target, 'staff', coalesce(item->>'id', item->>'name'));
      keep_staff := array_append(keep_staff, local_id);
      insert into public.staff (
        id, salon_id, name, full_name, role_title, phone, bio,
        avatar_path, profile_photo_url, is_active, is_public
      )
      values (
        local_id, target, btrim(item->>'name'), btrim(item->>'name'),
        item->>'role', item->>'phone', item->>'bio',
        item->>'avatarUrl', item->>'avatarUrl',
        coalesce(item->>'status', 'Available') <> 'Inactive',
        coalesce(item->>'status', 'Available') <> 'Inactive'
      )
      on conflict (id) do update set
        name = excluded.name,
        full_name = excluded.full_name,
        role_title = excluded.role_title,
        phone = excluded.phone,
        bio = excluded.bio,
        avatar_path = excluded.avatar_path,
        profile_photo_url = excluded.profile_photo_url,
        is_active = excluded.is_active,
        is_public = excluded.is_active,
        updated_at = now()
      where public.staff.salon_id = target;
      get diagnostics changed = row_count;
      if changed <> 1 then
        raise exception 'Cross-tenant staff write rejected' using errcode = '42501';
      end if;

      delete from public.staff_services where staff_id = local_id;
      if jsonb_typeof(item->'assignedServices') = 'array' then
        for schedule in select value from jsonb_array_elements(item->'assignedServices') loop
          svc_id := public.nexora_catalog_uuid(target, 'service', trim(both '"' from schedule::text));
          if not exists (select 1 from public.services s where s.id = svc_id and s.salon_id = target and s.is_active = true) then
            raise exception 'Assigned service is not available in this salon' using errcode = '22023';
          end if;
          insert into public.staff_services (staff_id, service_id, is_active)
          values (local_id, studioflow_private.normalized_editor_assignment_id(target, trim(both '"' from schedule::text), p_state), true)
          on conflict (staff_id, service_id) do update set is_active = true;
        end loop;
      end if;

      if jsonb_typeof(item->'schedule') = 'array' then
        delete from public.staff_schedules where staff_id = local_id;
        for schedule in select value from jsonb_array_elements(item->'schedule') loop
          day_index := case lower(coalesce(schedule->>'day', ''))
            when 'sunday' then 0 when 'monday' then 1 when 'tuesday' then 2
            when 'wednesday' then 3 when 'thursday' then 4 when 'friday' then 5
            when 'saturday' then 6 else null end;
          if day_index is null then
            raise exception 'Invalid staff schedule day' using errcode = '22023';
          end if;
          if coalesce((schedule->>'enabled')::boolean, false) and (
            nullif(schedule->>'fromTime', '')::time is null
            or nullif(schedule->>'toTime', '')::time is null
            or nullif(schedule->>'toTime', '')::time <= nullif(schedule->>'fromTime', '')::time
          ) then
            raise exception 'Invalid staff schedule time range' using errcode = '22023';
          end if;
          insert into public.staff_schedules (staff_id, day_of_week, start_time, end_time, is_working)
          values (
            local_id,
            day_index,
            coalesce(nullif(schedule->>'fromTime', '')::time, '09:00'::time),
            coalesce(nullif(schedule->>'toTime', '')::time, '18:00'::time),
            coalesce((schedule->>'enabled')::boolean, false)
          );
        end loop;
      end if;
    end loop;

    update public.staff
    set is_active = false, is_public = false, updated_at = now()
    where salon_id = target
      and not (id = any(keep_staff));
  end if;

  insert into public.owner_editor_state (owner_id, state, updated_at)
  values (
    actor,
    jsonb_set(jsonb_set(p_state, '{profile}', profile, true), '{salonId}', to_jsonb(target::text), true),
    now()
  )
  on conflict (owner_id) do update set
    state = excluded.state,
    updated_at = now();
end;
$function$;


-- This SECURITY DEFINER entry point contains its own auth.uid() and owner-salon
-- checks. Prevent unauthenticated (including PUBLIC-inherited) invocation.
revoke all on function public.nexora_save_owner_workspace(jsonb) from public, anon;
grant execute on function public.nexora_save_owner_workspace(jsonb) to authenticated;
grant execute on function public.nexora_catalog_uuid(uuid,text,text) to authenticated;

commit;
