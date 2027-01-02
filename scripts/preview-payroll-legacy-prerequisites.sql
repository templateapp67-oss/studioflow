-- Dedicated registration Preview only; never a canonical migration.
-- Source: 2026-12-31 read-only PostgreSQL catalog comparison of missing
-- pre-existing staff/payroll relations, columns, FKs, unique keys and RLS
-- against the current hosted schema. No data or secrets copied.
-- The original 20261203184000 migration adds salary/allowance/incentive,
-- commission-source, and payout payroll-record fields itself; omit them here.
-- Extra historical staff projection columns are needed by the later true
-- 20261217110000 privacy migration. Do not use test-only fixture stand-ins.
do $preview_payroll$
begin
  if exists(select from auth.users) or exists(select from public.staff)
     or exists(select from public.bookings) then
    raise exception 'Preview payroll baseline requires empty Auth, staff and legacy bookings';
  end if;
end $preview_payroll$;

alter table public.staff
  add column if not exists deleted_at timestamptz,
  add column if not exists display_order integer not null default 0,
  add column if not exists auth_user_id uuid,
  add column if not exists primary_role text,
  add column if not exists app_access_role text,
  add column if not exists mobile text,
  add column if not exists commission_percent numeric(5,2),
  add column if not exists hide_mobile_public boolean not null default true;

alter table public.bookings
  add column if not exists salon_id uuid,
  add column if not exists staff_id uuid,
  add column if not exists appointment_date date,
  add column if not exists service_name_snapshot text,
  add column if not exists service_price_paise bigint,
  add column if not exists booking_status text;

do $preview_payroll_constraints$
begin
  if not exists(select from pg_constraint where conrelid='public.staff'::regclass and conname='staff_auth_user_id_fkey') then
    alter table public.staff add constraint staff_auth_user_id_fkey foreign key(auth_user_id) references auth.users(id) on delete set null;
  end if;
  if not exists(select from pg_constraint where conrelid='public.staff'::regclass and conname='staff_app_access_role_check') then
    alter table public.staff add constraint staff_app_access_role_check check(app_access_role is null or app_access_role in ('owner_admin','manager','service_provider','receptionist','limited_staff')) not valid;
  end if;
  if not exists(select from pg_constraint where conrelid='public.staff'::regclass and conname='staff_commission_percent_check') then
    alter table public.staff add constraint staff_commission_percent_check check(commission_percent is null or commission_percent between 0 and 100) not valid;
  end if;
  if not exists(select from pg_constraint where conrelid='public.bookings'::regclass and conname='bookings_salon_id_fkey') then
    alter table public.bookings add constraint bookings_salon_id_fkey foreign key(salon_id) references public.salons(id) on delete restrict;
  end if;
  if not exists(select from pg_constraint where conrelid='public.bookings'::regclass and conname='bookings_staff_id_fkey') then
    alter table public.bookings add constraint bookings_staff_id_fkey foreign key(staff_id) references public.staff(id) on delete set null;
  end if;
  if not exists(select from pg_constraint where conrelid='public.bookings'::regclass and conname='bookings_booking_status_check') then
    alter table public.bookings add constraint bookings_booking_status_check check(booking_status in ('pending_payment','confirmed','upcoming','in_progress','completed','cancelled','no_show','expired')) not valid;
  end if;
  if not exists(select from pg_constraint where conrelid='public.bookings'::regclass and conname='bookings_service_price_paise_check') then
    alter table public.bookings add constraint bookings_service_price_paise_check check(service_price_paise is null or service_price_paise>=0) not valid;
  end if;
end $preview_payroll_constraints$;
create index if not exists staff_auth_user_id_idx on public.staff(auth_user_id);

create table if not exists public.staff_payroll_records (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete cascade,
  period_start date not null,
  period_end date not null,
  gross_amount numeric(12,2) not null default 0,
  commission_amount numeric(12,2) not null default 0,
  deductions numeric(12,2) not null default 0,
  net_amount numeric(12,2) not null default 0,
  status text not null default 'draft',
  approved_by uuid references auth.users(id) on delete set null,
  paid_at timestamptz,
  unique(staff_id,period_start,period_end)
);
create table if not exists public.staff_payroll_commissions (
  id uuid primary key default gen_random_uuid(),
  payroll_id uuid not null references public.staff_payroll_records(id) on delete cascade,
  booking_id uuid references public.bookings(id) on delete set null,
  basis_amount numeric(12,2) not null default 0,
  commission_amount numeric(12,2) not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists public.staff_payout_runs (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  period_start date not null,
  period_end date not null,
  status text not null default 'draft',
  total_amount numeric(12,2) not null default 0,
  approved_by uuid references auth.users(id) on delete set null,
  paid_at timestamptz,
  unique(salon_id,period_start,period_end)
);
create table if not exists public.staff_payout_items (
  id uuid primary key default gen_random_uuid(),
  payout_run_id uuid not null references public.staff_payout_runs(id) on delete cascade,
  staff_id uuid not null references public.staff(id) on delete cascade,
  amount numeric(12,2) not null default 0,
  status text not null default 'pending',
  payment_reference text,
  paid_at timestamptz
);

do $preview_payroll_empty$
begin
  if exists(select from public.staff_payroll_records) or exists(select from public.staff_payroll_commissions)
     or exists(select from public.staff_payout_runs) or exists(select from public.staff_payout_items) then
    raise exception 'Preview payroll tables must be empty';
  end if;
end $preview_payroll_empty$;

alter table public.staff_payroll_records enable row level security;
alter table public.staff_payroll_commissions enable row level security;
alter table public.staff_payout_runs enable row level security;
alter table public.staff_payout_items enable row level security;
revoke all on public.staff_payroll_records,public.staff_payroll_commissions,public.staff_payout_runs,public.staff_payout_items from public,anon,authenticated,service_role;
grant all on public.staff_payroll_records,public.staff_payroll_commissions,public.staff_payout_runs,public.staff_payout_items to service_role;
grant select on public.staff_payroll_records,public.staff_payroll_commissions,public.staff_payout_runs,public.staff_payout_items to authenticated;
-- Exact older owner policies from the hosted catalog; newer owner-select
-- policies are added by the original payroll migration, not by this prelude.
drop policy if exists staff_payroll_owner on public.staff_payroll_records;
create policy staff_payroll_owner on public.staff_payroll_records for all to authenticated
  using(exists(select 1 from public.staff s where s.id=staff_payroll_records.staff_id and public.is_my_salon(s.salon_id)))
  with check(exists(select 1 from public.staff s where s.id=staff_payroll_records.staff_id and public.is_my_salon(s.salon_id)));
drop policy if exists staff_payout_runs_owner on public.staff_payout_runs;
create policy staff_payout_runs_owner on public.staff_payout_runs for all to authenticated
  using(public.is_my_salon(salon_id)) with check(public.is_my_salon(salon_id));
