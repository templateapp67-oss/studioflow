begin;

-- Staff is read from both public websites and the owner-only payroll screen.
-- RLS alone cannot protect confidential columns when the public and payroll
-- SELECT policies are permissive (PostgreSQL ORs those policies). Remove the
-- broad legacy public rule and keep the live-site projection explicit.
alter table public.staff enable row level security;
drop policy if exists staff_public_read on public.staff;
drop policy if exists public_live_site_staff_read on public.staff;
create policy public_live_site_staff_read on public.staff
  for select to anon, authenticated
  using (
    is_active is true
    and is_public is true
    and deleted_at is null
    and exists (
      select 1
      from public.salons as salon
      where salon.id = staff.salon_id
        and salon.is_active is true
        and salon.deleted_at is null
    )
  );

-- Reassert the existing owner CRUD policy explicitly. The helper resolves only
-- active owner memberships for active, non-deleted salons; both USING and
-- WITH CHECK prevent cross-tenant reads/writes and salon_id reassignment.
drop policy if exists staff_owner_all on public.staff;
create policy staff_owner_all on public.staff
  for all to authenticated
  using (public.is_my_salon(salon_id))
  with check (public.is_my_salon(salon_id));

-- Revoke the table-level and any column-level grants. Only presentation fields
-- used by the published-site projection remain available to public clients.
revoke all privileges on table public.staff from public, anon, authenticated;
revoke all privileges (
  id, salon_id, role_id, name, full_name, role_title, bio, profile_photo_url,
  avatar_path, phone, email, specialties, employment_status, is_active,
  is_public, commission_rate, editor_key, created_at, updated_at, deleted_at,
  display_order, auth_user_id, primary_role, app_access_role, mobile,
  commission_percent, hide_mobile_public, base_salary, monthly_allowance
) on table public.staff from public, anon, authenticated;

grant select (
  id, salon_id, name, full_name, role_title, bio, profile_photo_url,
  is_active, is_public, deleted_at, display_order, primary_role
) on table public.staff to anon, authenticated;

-- Authenticated owners retain direct staff writes, but the owner-only
-- staff_owner_all policy above applies to INSERT, UPDATE, DELETE and row
-- ownership changes. Anon and PUBLIC never receive a write grant.
revoke insert, update, delete on table public.staff from public, anon, authenticated;
grant insert, update, delete on table public.staff to authenticated;

-- Salary is exposed only through this owner-checked, narrow payroll projection.
-- The public staff table grant never includes salary, commission, contact,
-- authentication, employment-status, or editor-key columns.
create or replace function public.staff_payroll_owner_staff(p_salon_id uuid)
returns table (
  id uuid,
  name text,
  role_title text,
  base_salary numeric,
  monthly_allowance numeric,
  commission_rate numeric,
  commission_percent numeric,
  is_active boolean,
  deleted_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $function$
begin
  if auth.uid() is null or p_salon_id is null
     or public.staff_payroll_is_owner_salon(p_salon_id) is not true then
    raise exception 'Salon owner access required' using errcode = '42501';
  end if;

  return query
    select s.id, s.name, s.role_title, s.base_salary, s.monthly_allowance,
           s.commission_rate, s.commission_percent, s.is_active, s.deleted_at
    from public.staff as s
    where s.salon_id = p_salon_id
      and s.deleted_at is null
    order by s.name, s.id;
end;
$function$;

revoke all privileges on function public.staff_payroll_owner_staff(uuid) from public, anon, authenticated;
grant execute on function public.staff_payroll_owner_staff(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
