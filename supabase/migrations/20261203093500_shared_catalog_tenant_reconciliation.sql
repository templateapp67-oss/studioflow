-- Reconcile shared salon/catalogue objects and owner membership helper from the
-- connected production PostgreSQL catalog. No production rows are copied.
-- The public live-site policy also explicitly excludes soft-deleted salons.
begin;

-- Growth-partner metadata used by the existing partner/editor experience.
alter table public.growth_partners
  add column if not exists id uuid,
  add column if not exists work_area text,
  add column if not exists banned_at timestamptz,
  add column if not exists ban_reason text,
  add column if not exists deleted_by uuid,
  add column if not exists deleted_at timestamptz;

update public.growth_partners
set id = gen_random_uuid()
where id is null;
alter table public.growth_partners
  alter column id set default gen_random_uuid(),
  alter column id set not null;

-- Salon directory and template presentation metadata.
alter table public.salons
  add column if not exists address text,
  add column if not exists area text,
  add column if not exists city text,
  add column if not exists email text,
  add column if not exists landmark text,
  add column if not exists latitude numeric,
  add column if not exists longitude numeric,
  add column if not exists mobile text,
  add column if not exists pincode text,
  add column if not exists state text,
  add column if not exists whatsapp text,
  add column if not exists subdomain text,
  add column if not exists custom_domain text,
  add column if not exists business_type text not null default 'hair_salon',
  add column if not exists tagline text,
  add column if not exists about text,
  add column if not exists logo_url text,
  add column if not exists cover_image_url text,
  add column if not exists primary_color text,
  add column if not exists accent_color text,
  add column if not exists theme_key text,
  add column if not exists template_key text,
  add column if not exists is_listed boolean not null default true,
  add column if not exists is_verified boolean not null default false,
  add column if not exists online_booking_enabled boolean not null default true,
  add column if not exists currency text not null default 'INR',
  add column if not exists country_code text not null default 'IN',
  add column if not exists status text not null default 'active';

-- Match production's nullable owner association for normalized catalogue entries.
alter table public.services alter column owner_id drop not null;

-- Restore validated/NOT VALID checks exactly as the production catalog defines them.
do $constraints$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.salon_services'::regclass
      and conname='salon_services_duration_check'
  ) then
    alter table public.salon_services
      add constraint salon_services_duration_check
      check (duration_minutes > 0) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.salons'::regclass
      and conname='salons_latitude_check'
  ) then
    alter table public.salons
      add constraint salons_latitude_check
      check (latitude is null or (latitude >= -90 and latitude <= 90)) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.salons'::regclass
      and conname='salons_longitude_check'
  ) then
    alter table public.salons
      add constraint salons_longitude_check
      check (longitude is null or (longitude >= -180 and longitude <= 180)) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.salons'::regclass
      and conname='salons_status_check'
  ) then
    alter table public.salons
      add constraint salons_status_check
      check (status = any(array['active','inactive','suspended','archived']::text[])) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.services'::regclass
      and conname='services_salon_id_fkey'
  ) then
    alter table public.services
      add constraint services_salon_id_fkey
      foreign key (salon_id) references public.salons(id) not valid;
  end if;
end
$constraints$;

-- The stage catalog was checked for orphan service.salon_id values before adding
-- this FK; validate it so staging has the same referential guarantee as production.
alter table public.services validate constraint services_salon_id_fkey;

-- Recreate production lookup indexes. IF NOT EXISTS makes replay safe.
create index if not exists growth_partners_area_idx
  on public.growth_partners(work_area) where work_area is not null;
create unique index if not exists growth_partners_id_key
  on public.growth_partners(id);
create index if not exists growth_partners_live_idx
  on public.growth_partners(is_active) where deleted_at is null;
create index if not exists salon_services_active_idx
  on public.salon_services(salon_id,is_active,status);
create index if not exists salon_services_salon_id_idx
  on public.salon_services(salon_id);
create index if not exists salons_organization_id_idx
  on public.salons(organization_id);
create unique index if not exists salons_slug_lower_uidx
  on public.salons(lower(slug)) where deleted_at is null;
create index if not exists nexora_services_salon_lookup
  on public.services(salon_id);

-- Owner lookup is deliberately owner-only (not manager), active-membership-only,
-- and excludes disabled/soft-deleted salons. All identifiers are schema-qualified.
create or replace function public.nexora_owner_salon_ids()
returns setof uuid
language sql
stable
security definer
set search_path to 'pg_catalog','public','pg_temp'
set row_security to 'off'
as $function$
  select s.id
  from public.salons s
  join public.organization_members om
    on om.organization_id = s.organization_id
  where om.user_id = auth.uid()
    and om.role = 'owner'
    and om.status = 'active'
    and s.deleted_at is null
    and s.is_active = true
$function$;

revoke all on function public.nexora_owner_salon_ids() from public, anon;
grant execute on function public.nexora_owner_salon_ids() to authenticated, service_role;

-- Tenant isolation and public directory visibility.
alter table public.growth_partners enable row level security;
alter table public.salon_services enable row level security;
alter table public.salons enable row level security;
alter table public.services enable row level security;

drop policy if exists public_live_site_salons_read on public.salons;
create policy public_live_site_salons_read on public.salons
  for select to anon, authenticated
  using (is_active is true and deleted_at is null);

drop policy if exists salons_public_read on public.salons;
create policy salons_public_read on public.salons
  for select to anon, authenticated
  using (is_active = true and deleted_at is null);

drop policy if exists salons_owner_all on public.salons;
create policy salons_owner_all on public.salons
  for all to authenticated
  using (id in (select public.nexora_owner_salon_ids()))
  with check (id in (select public.nexora_owner_salon_ids()));

drop policy if exists nexora_editor_repair_own on public.services;
create policy nexora_editor_repair_own on public.services
  for all to authenticated
  using (salon_id in (select public.nexora_owner_salon_ids()))
  with check (salon_id in (select public.nexora_owner_salon_ids()));

drop policy if exists services_owner_all on public.services;
create policy services_owner_all on public.services
  for all to authenticated
  using (
    salon_id in (select public.nexora_owner_salon_ids())
    or (salon_id is null and owner_id = auth.uid())
  )
  with check (
    salon_id in (select public.nexora_owner_salon_ids())
    or (salon_id is null and owner_id = auth.uid())
  );

-- Match the connected production ACLs. RLS still controls which rows are visible.
revoke all on table public.growth_partners from public, anon, authenticated, service_role;
grant select on table public.growth_partners to authenticated;
grant all on table public.growth_partners to service_role;

revoke all on table public.salon_services from public, anon, authenticated, service_role;
grant all on table public.salon_services to service_role;

revoke all on table public.salons from public, anon, authenticated, service_role;
grant select on table public.salons to anon;
grant all on table public.salons to authenticated;
grant all on table public.salons to service_role;

revoke all on table public.services from public, anon, authenticated, service_role;
grant all on table public.services to authenticated;
grant all on table public.services to service_role;

commit;
