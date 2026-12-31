-- Dedicated registration Preview only; never a canonical migration.
-- 2026-12-31 scoped read-only catalog of existing staff_schedules: exact
-- columns, constraints, trigger and tenant policies. No customer/staff data.
-- The independently tracked staff_services relation already exists.
do $preview_schedule$
begin
  if exists(select from auth.users) or exists(select from public.staff)
     or exists(select from public.staff_services) then
    raise exception 'Preview staff schedule baseline requires empty Auth and staff';
  end if;
  if to_regclass('public.staff_schedules') is not null then
    if exists(select from public.staff_schedules) then
      raise exception 'Preview staff schedule baseline requires empty schedules';
    end if;
  end if;
end $preview_schedule$;

create table if not exists public.staff_schedules (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete cascade,
  day_of_week smallint not null constraint staff_schedules_day_of_week_check check(day_of_week between 0 and 6),
  start_time time without time zone,
  end_time time without time zone,
  is_off boolean not null default false,
  is_working boolean default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(staff_id,day_of_week)
);
create unique index if not exists staff_schedules_staff_day_uidx on public.staff_schedules(staff_id,day_of_week);
alter table public.staff_schedules enable row level security;
revoke all on public.staff_schedules from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.staff_schedules to authenticated;
grant all on public.staff_schedules to service_role;
do $preview_schedule_policies$
begin
  if not exists(select from pg_constraint where conrelid='public.staff_schedules'::regclass and conname='staff_schedules_day_check') then
    alter table public.staff_schedules add constraint staff_schedules_day_check check(day_of_week between 0 and 6) not valid;
  end if;
  if not exists(select from pg_trigger where tgrelid='public.staff_schedules'::regclass and tgname='trg_staff_schedules_set_updated_at') then
    create trigger trg_staff_schedules_set_updated_at before update on public.staff_schedules
      for each row execute function public.set_updated_at();
  end if;
  if not exists(select from pg_policies where schemaname='public' and tablename='staff_schedules' and policyname='nexora_editor_repair_own') then
    create policy nexora_editor_repair_own on public.staff_schedules for all to authenticated
      using (exists(select 1 from public.staff st where st.id=staff_schedules.staff_id and st.salon_id in (select public.nexora_owner_salon_ids())))
      with check (exists(select 1 from public.staff st where st.id=staff_schedules.staff_id and st.salon_id in (select public.nexora_owner_salon_ids())));
  end if;
  if not exists(select from pg_policies where schemaname='public' and tablename='staff_schedules' and policyname='staff_schedules_owner_all') then
    create policy staff_schedules_owner_all on public.staff_schedules for all to authenticated
      using (exists(select 1 from public.staff st where st.id=staff_schedules.staff_id and st.salon_id in (select public.nexora_owner_salon_ids())))
      with check (exists(select 1 from public.staff st where st.id=staff_schedules.staff_id and st.salon_id in (select public.nexora_owner_salon_ids())));
  end if;
  if not exists(select from pg_policies where schemaname='public' and tablename='staff_schedules' and policyname='staff_schedules_owner') then
    create policy staff_schedules_owner on public.staff_schedules for all to authenticated
      using (exists(select 1 from public.staff s where s.id=staff_schedules.staff_id and public.is_my_salon(s.salon_id)))
      with check (exists(select 1 from public.staff s where s.id=staff_schedules.staff_id and public.is_my_salon(s.salon_id)));
  end if;
end $preview_schedule_policies$;
