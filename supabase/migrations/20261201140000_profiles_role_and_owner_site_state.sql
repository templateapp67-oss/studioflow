begin;

-- Role selected on /login ("customer" or "owner").
--
-- Until now the role only lived in auth.users.raw_user_meta_data, which is not
-- queryable in SQL, RLS policies or reporting. This migration mirrors it onto
-- public.profiles so the value is durable and server-side readable, while the
-- metadata copy stays the value the browser writes.
--
-- Nothing here grants access: the role is a routing and reporting hint. Salon
-- data is still protected by the existing RLS policies and the private schema
-- functions, and a profile with role = 'customer' can never read another
-- salon's rows.
alter table public.profiles add column if not exists role text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_role_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_role_check
      check (role is null or role in ('customer', 'owner'));
  end if;
end
$$;

comment on column public.profiles.role is
  'Role chosen on the sign-in page: customer or owner. NULL means the account predates role selection and is treated as unknown; it is never inferred from business data.';

create index if not exists profiles_role_idx on public.profiles (role) where role is not null;

-- Backfill from the metadata that the browser already writes. Only rows that
-- still have no role are touched, so a reviewed role is never replaced.
update public.profiles p
set role = u.raw_user_meta_data ->> 'role',
    updated_at = now()
from auth.users u
where p.id = u.id
  and p.role is null
  and u.raw_user_meta_data ->> 'role' in ('customer', 'owner');

-- New accounts inherit the role from the sign-up metadata in the same insert
-- that creates the profile, so there is no window where the column is missing.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_role text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'role', '')), '');
begin
  if v_role is not null and v_role not in ('customer', 'owner') then
    v_role := null;
  end if;
  insert into public.profiles (
    id, email, full_name, salon_name, phone_number, phone, whatsapp, city, role
  ) values (
    new.id,
    new.email,
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'salon_name'), ''),
    nullif(btrim(coalesce(new.raw_user_meta_data ->> 'phone_number', new.raw_user_meta_data ->> 'phone')), ''),
    nullif(btrim(coalesce(new.raw_user_meta_data ->> 'phone_number', new.raw_user_meta_data ->> 'phone')), ''),
    nullif(btrim(coalesce(new.raw_user_meta_data ->> 'phone_number', new.raw_user_meta_data ->> 'phone')), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'city'), ''),
    v_role
  )
  on conflict (id) do update set
    email = coalesce(public.profiles.email, excluded.email),
    full_name = case
      when nullif(btrim(public.profiles.full_name), '') is null or lower(btrim(public.profiles.full_name)) = 'user'
        then excluded.full_name else public.profiles.full_name end,
    salon_name = coalesce(nullif(btrim(public.profiles.salon_name), ''), excluded.salon_name),
    phone_number = coalesce(nullif(btrim(public.profiles.phone_number), ''), excluded.phone_number),
    phone = coalesce(nullif(btrim(public.profiles.phone), ''), excluded.phone),
    whatsapp = coalesce(nullif(btrim(public.profiles.whatsapp), ''), excluded.whatsapp),
    city = coalesce(nullif(btrim(public.profiles.city), ''), excluded.city),
    role = coalesce(public.profiles.role, excluded.role),
    updated_at = now();
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

-- Sign-in (password and Google) backfills the role through
-- auth.updateUser({ data: { role } }). The trigger copies a valid value onto a
-- profile that has none and leaves every other profile untouched, so an
-- existing role is never overwritten by a later session.
create or replace function studioflow_private.sync_profile_role_from_metadata()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'role', '')), '');
begin
  if v_role is null or v_role not in ('customer', 'owner') then
    return new;
  end if;
  update public.profiles
  set role = v_role,
      updated_at = now()
  where id = new.id
    and role is null;
  return new;
end;
$$;

revoke all on function studioflow_private.sync_profile_role_from_metadata() from public, anon, authenticated;

drop trigger if exists studioflow_profile_role_sync on auth.users;
create trigger studioflow_profile_role_sync
  after update of raw_user_meta_data on auth.users
  for each row execute function studioflow_private.sync_profile_role_from_metadata();

notify pgrst, 'reload schema';

commit;
