-- Test-only schema stand-ins for Nexora-era salon/staff relations.
-- These relations already exist in the hosted project but are outside the
-- reduced backend migration chain used by scripts/lib/offline-migrated-db.mjs.
-- This file is never deployed and must not be copied into supabase/migrations.

alter table public.salons
  add column if not exists organization_id uuid,
  add column if not exists name text not null default 'Test Salon',
  add column if not exists timezone text not null default 'Asia/Kolkata';

create table if not exists public.organization_members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null,
  status text not null default 'active',
  created_at timestamptz not null default now()
);
create unique index if not exists offline_org_membership_unique
  on public.organization_members(organization_id,user_id,role);

create table if not exists public.staff (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  name text not null,
  role_title text,
  employment_status text not null default 'active',
  is_active boolean not null default true,
  deleted_at timestamptz,
  commission_rate numeric not null default 0,
  commission_percent numeric,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.staff enable row level security;
grant select, insert, update on public.staff to authenticated;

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
  approved_by uuid,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  constraint offline_staff_payroll_period_unique unique(staff_id,period_start,period_end)
);
alter table public.staff_payroll_records enable row level security;

create table if not exists public.staff_payroll_commissions (
  id uuid primary key default gen_random_uuid(),
  payroll_id uuid not null references public.staff_payroll_records(id) on delete cascade,
  booking_id uuid,
  basis_amount numeric(12,2) not null default 0,
  commission_amount numeric(12,2) not null default 0,
  created_at timestamptz not null default now()
);
alter table public.staff_payroll_commissions enable row level security;

create table if not exists public.staff_payout_runs (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  period_start date not null,
  period_end date not null,
  status text not null default 'draft',
  total_amount numeric(12,2) not null default 0,
  approved_by uuid,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  constraint offline_staff_payout_period_unique unique(salon_id,period_start,period_end)
);
alter table public.staff_payout_runs enable row level security;

create table if not exists public.staff_payout_items (
  id uuid primary key default gen_random_uuid(),
  payout_run_id uuid not null references public.staff_payout_runs(id) on delete cascade,
  staff_id uuid not null references public.staff(id) on delete cascade,
  amount numeric(12,2) not null default 0,
  status text not null default 'pending',
  payment_reference text,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.staff_payout_items enable row level security;

create table if not exists public.salon_services (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  name text not null,
  price numeric(12,2) not null default 0,
  is_active boolean not null default true,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.salon_services enable row level security;

-- The live booking relation contains the following nullable legacy fields;
-- some offline runs only need the table as a foreign-key/reference target.
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid,
  staff_id uuid,
  service_id uuid,
  service_name text,
  service_name_snapshot text,
  service_price_paise bigint,
  total_amount numeric(12,2),
  booking_date date,
  appointment_date date,
  booking_status text,
  status text
);
alter table public.bookings
  add column if not exists salon_id uuid,
  add column if not exists staff_id uuid,
  add column if not exists service_id uuid,
  add column if not exists service_name text,
  add column if not exists service_name_snapshot text,
  add column if not exists service_price_paise bigint,
  add column if not exists total_amount numeric(12,2),
  add column if not exists booking_date date,
  add column if not exists appointment_date date,
  add column if not exists booking_status text,
  add column if not exists status text;

grant select on public.staff_payroll_records, public.staff_payout_runs,
  public.staff_payroll_commissions, public.staff_payout_items,
  public.salon_services to authenticated;
