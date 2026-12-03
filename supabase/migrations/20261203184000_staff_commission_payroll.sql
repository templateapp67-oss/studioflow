-- Staff commission rules and monthly payroll automation.
-- Additive only: existing staff, booking and payroll records are not backfilled or rewritten.
begin;

alter table public.staff
  add column if not exists base_salary numeric(12,2) not null default 0,
  add column if not exists monthly_allowance numeric(12,2) not null default 0;

alter table public.staff
  drop constraint if exists staff_base_salary_nonnegative,
  drop constraint if exists staff_monthly_allowance_nonnegative,
  drop constraint if exists staff_commission_rate_range,
  drop constraint if exists staff_commission_percent_range;
alter table public.staff
  add constraint staff_base_salary_nonnegative check (base_salary >= 0),
  add constraint staff_monthly_allowance_nonnegative check (monthly_allowance >= 0),
  add constraint staff_commission_rate_range check (commission_rate between 0 and 100),
  add constraint staff_commission_percent_range check (commission_percent is null or commission_percent between 0 and 100);

alter table public.staff_payroll_records
  add column if not exists base_salary numeric(12,2) not null default 0,
  add column if not exists allowances numeric(12,2) not null default 0,
  add column if not exists incentive_amount numeric(12,2) not null default 0,
  add column if not exists advance_deduction numeric(12,2) not null default 0;

alter table public.staff_payroll_commissions
  add column if not exists source_type text,
  add column if not exists source_id uuid,
  add column if not exists item_name_snapshot text,
  add column if not exists commission_rate_percent numeric(5,2);

alter table public.staff_payout_items
  add column if not exists payroll_record_id uuid references public.staff_payroll_records(id) on delete set null;

create index if not exists staff_payroll_commissions_source_idx
  on public.staff_payroll_commissions(payroll_id, source_type, source_id)
  where source_type is not null and source_id is not null;

create index if not exists staff_payout_items_payroll_record_idx
  on public.staff_payout_items(payroll_record_id);

create table if not exists public.staff_products (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  sku text not null default '',
  unit_price numeric(12,2) not null check (unit_price >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists staff_products_salon_sku_idx
  on public.staff_products(salon_id, lower(sku))
  where sku <> '';

create index if not exists staff_products_salon_active_idx
  on public.staff_products(salon_id, is_active, name);

create table if not exists public.staff_commission_rules (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  staff_id uuid references public.staff(id) on delete cascade,
  sale_type text not null check (sale_type in ('service', 'product')),
  -- NULL applies to every item of the selected sale type.
  item_id uuid,
  min_period_sales numeric(12,2) not null default 0 check (min_period_sales >= 0),
  max_period_sales numeric(12,2) check (max_period_sales is null or max_period_sales >= min_period_sales),
  rate_percent numeric(5,2) not null check (rate_percent between 0 and 100),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists staff_commission_rules_lookup_idx
  on public.staff_commission_rules(salon_id, sale_type, staff_id, item_id, min_period_sales desc)
  where is_active;

create table if not exists public.staff_incentive_rules (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  staff_id uuid references public.staff(id) on delete cascade,
  metric_type text not null check (metric_type in ('service_sales', 'product_sales', 'combined_sales')),
  period_type text not null default 'monthly' check (period_type = 'monthly'),
  target_amount numeric(12,2) not null check (target_amount > 0),
  reward_type text not null check (reward_type in ('fixed', 'percent')),
  reward_value numeric(12,2) not null check (reward_value >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists staff_incentive_rules_lookup_idx
  on public.staff_incentive_rules(salon_id, metric_type, staff_id, target_amount desc)
  where is_active;

alter table public.staff_incentive_rules
  drop constraint if exists staff_incentive_percent_range;
alter table public.staff_incentive_rules
  add constraint staff_incentive_percent_range
  check (reward_type <> 'percent' or reward_value <= 100);

create table if not exists public.staff_booking_stylist_mappings (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  staff_id uuid not null references public.staff(id) on delete cascade,
  booking_stylist_id text not null check (char_length(btrim(booking_stylist_id)) between 1 and 160),
  booking_stylist_name text not null default '',
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint staff_booking_stylist_mappings_salon_stylist_key unique (salon_id, booking_stylist_id)
);

create index if not exists staff_booking_stylist_mappings_staff_idx
  on public.staff_booking_stylist_mappings(salon_id, staff_id);

create table if not exists public.staff_product_sales (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  product_id uuid not null references public.staff_products(id) on delete restrict,
  staff_id uuid not null references public.staff(id) on delete restrict,
  sale_date date not null default current_date,
  quantity numeric(10,2) not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0 and discount_amount <= quantity * unit_price),
  net_amount numeric(12,2) generated always as (round(quantity * unit_price - discount_amount, 2)) stored,
  status text not null default 'completed' check (status in ('completed', 'voided')),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists staff_product_sales_period_idx
  on public.staff_product_sales(salon_id, sale_date, staff_id)
  where status = 'completed';

create or replace function public.staff_payroll_is_owner_salon(p_salon_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select p_salon_id is not null
    and exists (
      select 1
      from public.salons s
      join public.organization_members om
        on om.organization_id = s.organization_id
      where s.id = p_salon_id
        and om.user_id = (select auth.uid())
        and om.role = 'owner'
        and om.status = 'active'
        and s.is_active is true
        and s.deleted_at is null
    )
$function$;

revoke all on function public.staff_payroll_is_owner_salon(uuid) from public, anon;
grant execute on function public.staff_payroll_is_owner_salon(uuid) to authenticated;

-- Add explicit, tracked owner SELECT paths for legacy Nexora tables. The
-- existing policies remain additive; this module does not depend on their
-- historical helper implementation to read its own salon data.
alter table public.staff enable row level security;
drop policy if exists staff_payroll_owner_select on public.staff;
create policy staff_payroll_owner_select on public.staff
  for select to authenticated
  using (public.staff_payroll_is_owner_salon(salon_id));

alter table public.services enable row level security;
drop policy if exists staff_payroll_services_owner_select on public.services;
create policy staff_payroll_services_owner_select on public.services
  for select to authenticated
  using (public.staff_payroll_is_owner_salon(salon_id));

alter table public.salon_services enable row level security;
drop policy if exists staff_payroll_salon_services_owner_select on public.salon_services;
create policy staff_payroll_salon_services_owner_select on public.salon_services
  for select to authenticated
  using (public.staff_payroll_is_owner_salon(salon_id));

alter table public.staff_payroll_records enable row level security;
drop policy if exists staff_payroll_records_owner_select on public.staff_payroll_records;
create policy staff_payroll_records_owner_select on public.staff_payroll_records
  for select to authenticated
  using (
    exists (
      select 1 from public.staff s
      where s.id = staff_payroll_records.staff_id
        and public.staff_payroll_is_owner_salon(s.salon_id)
    )
  );

alter table public.staff_payout_runs enable row level security;
drop policy if exists staff_payout_runs_owner_select on public.staff_payout_runs;
create policy staff_payout_runs_owner_select on public.staff_payout_runs
  for select to authenticated
  using (public.staff_payroll_is_owner_salon(salon_id));

grant select on public.staff, public.services, public.salon_services,
  public.staff_payroll_records, public.staff_payout_runs to authenticated;

create or replace function public.staff_commission_rule_guard()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $function$
begin
  if new.staff_id is not null and not exists (
    select 1 from public.staff s
    where s.id = new.staff_id and s.salon_id = new.salon_id
  ) then
    raise exception 'Commission rule staff must belong to the selected salon' using errcode = '23514';
  end if;

  if new.item_id is not null and new.sale_type = 'product' and not exists (
    select 1 from public.staff_products p
    where p.id = new.item_id and p.salon_id = new.salon_id
  ) then
    raise exception 'Selected product does not belong to this salon' using errcode = '23514';
  end if;

  if new.item_id is not null and new.sale_type = 'service'
     and not exists (
       select 1 from public.services s
       where s.id = new.item_id and s.salon_id = new.salon_id
       union all
       select ss.id from public.salon_services ss
       where ss.id = new.item_id and ss.salon_id = new.salon_id
     ) then
    raise exception 'Selected service does not belong to this salon' using errcode = '23514';
  end if;

  new.updated_at := now();
  return new;
end;
$function$;

drop trigger if exists staff_commission_rule_guard on public.staff_commission_rules;
create trigger staff_commission_rule_guard
before insert or update on public.staff_commission_rules
for each row execute function public.staff_commission_rule_guard();

create or replace function public.staff_incentive_rule_guard()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $function$
begin
  if new.staff_id is not null and not exists (
    select 1 from public.staff s
    where s.id = new.staff_id and s.salon_id = new.salon_id
  ) then
    raise exception 'Incentive rule staff must belong to the selected salon' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end;
$function$;

drop trigger if exists staff_incentive_rule_guard on public.staff_incentive_rules;
create trigger staff_incentive_rule_guard
before insert or update on public.staff_incentive_rules
for each row execute function public.staff_incentive_rule_guard();

create or replace function public.staff_booking_mapping_guard()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $function$
begin
  if not exists (
    select 1 from public.staff s
    where s.id = new.staff_id and s.salon_id = new.salon_id
  ) then
    raise exception 'Mapped staff member must belong to the selected salon' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end;
$function$;

drop trigger if exists staff_booking_mapping_guard on public.staff_booking_stylist_mappings;
create trigger staff_booking_mapping_guard
before insert or update on public.staff_booking_stylist_mappings
for each row execute function public.staff_booking_mapping_guard();

create or replace function public.staff_payroll_record_amount_guard()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $function$
begin
  if coalesce(new.base_salary, 0) < 0
     or coalesce(new.allowances, 0) < 0
     or coalesce(new.commission_amount, 0) < 0
     or coalesce(new.incentive_amount, 0) < 0
     or coalesce(new.deductions, 0) < 0
     or coalesce(new.advance_deduction, 0) < 0 then
    raise exception 'Payroll components cannot be negative' using errcode = '22023';
  end if;
  new.gross_amount := coalesce(new.base_salary, 0)
    + coalesce(new.allowances, 0)
    + coalesce(new.commission_amount, 0)
    + coalesce(new.incentive_amount, 0);
  if coalesce(new.deductions, 0) + coalesce(new.advance_deduction, 0) > new.gross_amount then
    raise exception 'Deductions and advance recovery cannot exceed gross pay' using errcode = '22023';
  end if;
  new.net_amount := new.gross_amount
    - coalesce(new.deductions, 0)
    - coalesce(new.advance_deduction, 0);
  return new;
end;
$function$;

drop trigger if exists staff_payroll_record_amount_guard on public.staff_payroll_records;
create trigger staff_payroll_record_amount_guard
before insert or update of base_salary, allowances, commission_amount, incentive_amount, deductions, advance_deduction
on public.staff_payroll_records
for each row execute function public.staff_payroll_record_amount_guard();

create or replace function public.staff_product_sale_guard()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $function$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'completed' or new.created_by is distinct from (select auth.uid()) then
      raise exception 'Product sales must be recorded by the signed-in salon owner' using errcode = '42501';
    end if;
    if not exists (
      select 1 from public.staff s
      where s.id = new.staff_id and s.salon_id = new.salon_id
    ) or not exists (
      select 1 from public.staff_products p
      where p.id = new.product_id and p.salon_id = new.salon_id and p.is_active
    ) then
      raise exception 'Select an active product and a staff member from the same salon' using errcode = '23514';
    end if;
    return new;
  end if;

  if row(new.salon_id, new.product_id, new.staff_id, new.sale_date, new.quantity,
         new.unit_price, new.discount_amount, new.created_by)
     is distinct from
     row(old.salon_id, old.product_id, old.staff_id, old.sale_date, old.quantity,
         old.unit_price, old.discount_amount, old.created_by) then
    raise exception 'A recorded product sale is immutable; void it and enter a corrected sale' using errcode = '42501';
  end if;
  if old.status <> 'completed' or new.status <> 'voided' then
    raise exception 'Product sales may only be voided once' using errcode = '42501';
  end if;
  return new;
end;
$function$;

drop trigger if exists staff_product_sale_guard on public.staff_product_sales;
create trigger staff_product_sale_guard
before insert or update on public.staff_product_sales
for each row execute function public.staff_product_sale_guard();

alter table public.staff_products enable row level security;
alter table public.staff_commission_rules enable row level security;
alter table public.staff_incentive_rules enable row level security;
alter table public.staff_booking_stylist_mappings enable row level security;
alter table public.staff_product_sales enable row level security;
alter table public.staff_payroll_commissions enable row level security;
alter table public.staff_payout_items enable row level security;

drop policy if exists staff_products_owner_all on public.staff_products;
create policy staff_products_owner_all on public.staff_products
  for all to authenticated
  using (public.staff_payroll_is_owner_salon(salon_id))
  with check (public.staff_payroll_is_owner_salon(salon_id));

drop policy if exists staff_commission_rules_owner_all on public.staff_commission_rules;
create policy staff_commission_rules_owner_all on public.staff_commission_rules
  for all to authenticated
  using (public.staff_payroll_is_owner_salon(salon_id))
  with check (public.staff_payroll_is_owner_salon(salon_id));

drop policy if exists staff_incentive_rules_owner_all on public.staff_incentive_rules;
create policy staff_incentive_rules_owner_all on public.staff_incentive_rules
  for all to authenticated
  using (public.staff_payroll_is_owner_salon(salon_id))
  with check (public.staff_payroll_is_owner_salon(salon_id));

drop policy if exists staff_booking_stylist_mappings_owner_all on public.staff_booking_stylist_mappings;
create policy staff_booking_stylist_mappings_owner_all on public.staff_booking_stylist_mappings
  for all to authenticated
  using (public.staff_payroll_is_owner_salon(salon_id))
  with check (public.staff_payroll_is_owner_salon(salon_id));

drop policy if exists staff_product_sales_owner_select on public.staff_product_sales;
create policy staff_product_sales_owner_select on public.staff_product_sales
  for select to authenticated
  using (public.staff_payroll_is_owner_salon(salon_id));

drop policy if exists staff_product_sales_owner_insert on public.staff_product_sales;
create policy staff_product_sales_owner_insert on public.staff_product_sales
  for insert to authenticated
  with check (
    public.staff_payroll_is_owner_salon(salon_id)
    and created_by = (select auth.uid())
    and exists (select 1 from public.staff s where s.id = staff_product_sales.staff_id and s.salon_id = staff_product_sales.salon_id)
    and exists (select 1 from public.staff_products p where p.id = staff_product_sales.product_id and p.salon_id = staff_product_sales.salon_id and p.is_active)
  );

drop policy if exists staff_product_sales_owner_void on public.staff_product_sales;
create policy staff_product_sales_owner_void on public.staff_product_sales
  for update to authenticated
  using (public.staff_payroll_is_owner_salon(salon_id))
  with check (public.staff_payroll_is_owner_salon(salon_id));

drop policy if exists staff_payroll_commissions_owner_select on public.staff_payroll_commissions;
create policy staff_payroll_commissions_owner_select on public.staff_payroll_commissions
  for select to authenticated
  using (
    exists (
      select 1
      from public.staff_payroll_records pr
      join public.staff s on s.id = pr.staff_id
      where pr.id = payroll_id and public.staff_payroll_is_owner_salon(s.salon_id)
    )
  );

drop policy if exists staff_payout_items_owner_select on public.staff_payout_items;
create policy staff_payout_items_owner_select on public.staff_payout_items
  for select to authenticated
  using (
    exists (
      select 1
      from public.staff_payout_runs r
      where r.id = payout_run_id and public.staff_payroll_is_owner_salon(r.salon_id)
    )
  );

grant select, insert, update on public.staff_products to authenticated;
grant select, insert, update, delete on public.staff_commission_rules to authenticated;
grant select, insert, update, delete on public.staff_incentive_rules to authenticated;
grant select, insert, update, delete on public.staff_booking_stylist_mappings to authenticated;
grant select, insert, update on public.staff_product_sales to authenticated;
grant select on public.staff_payroll_records, public.staff_payroll_commissions,
  public.staff_payout_runs, public.staff_payout_items, public.salon_services to authenticated;

revoke insert, update, delete on public.staff_payroll_commissions from public, anon, authenticated;
revoke insert, update, delete on public.staff_payout_items from public, anon, authenticated;

create or replace function public.staff_payroll_owner_salons()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  actor uuid := (select auth.uid());
  result jsonb;
begin
  if actor is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object('id', s.id, 'name', s.name, 'timezone', s.timezone)
      order by lower(s.name), s.id
    ),
    '[]'::jsonb
  )
  into result
  from public.salons s
  join public.organization_members om on om.organization_id = s.organization_id
  where om.user_id = actor
    and om.role = 'owner'
    and om.status = 'active'
    and s.is_active
    and s.deleted_at is null;

  return result;
end;
$function$;

revoke all on function public.staff_payroll_owner_salons() from public, anon;
grant execute on function public.staff_payroll_owner_salons() to authenticated;

create or replace function public.staff_payroll_available_stylists(p_salon_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  result jsonb;
begin
  if (select auth.uid()) is null or not public.staff_payroll_is_owner_salon(p_salon_id) then
    raise exception 'Salon owner access required' using errcode = '42501';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'stylistId', source.stylist_id,
        'stylistName', source.stylist_name,
        'bookingCount', source.booking_count,
        'completedCount', source.completed_count,
        'staffId', coalesce(mapped.id, direct.id),
        'staffName', coalesce(mapped.name, direct.name)
      )
      order by lower(source.stylist_name), source.stylist_id
    ),
    '[]'::jsonb
  )
  into result
  from (
    select
      b.stylist_id,
      coalesce(max(nullif(b.payload ->> 'stylistName', '')), 'Unlabelled stylist') as stylist_name,
      count(*)::integer as booking_count,
      count(*) filter (where lower(b.status) = 'completed')::integer as completed_count
    from public.studioflow_bookings b
    join public.salons salon on salon.id = p_salon_id
    join public.organization_members om
      on om.organization_id = salon.organization_id
     and om.user_id = b.owner_id
     and om.role = 'owner'
     and om.status = 'active'
    group by b.stylist_id
  ) source
  left join public.staff_booking_stylist_mappings mapping
    on mapping.salon_id = p_salon_id
   and mapping.booking_stylist_id = source.stylist_id
  left join public.staff mapped
    on mapped.id = mapping.staff_id and mapped.salon_id = p_salon_id
  left join public.staff direct
    on direct.id::text = source.stylist_id and direct.salon_id = p_salon_id;

  return result;
end;
$function$;

revoke all on function public.staff_payroll_available_stylists(uuid) from public, anon;
grant execute on function public.staff_payroll_available_stylists(uuid) to authenticated;

create or replace function public.staff_payroll_update_salary(
  p_staff_id uuid,
  p_base_salary numeric,
  p_monthly_allowance numeric,
  p_commission_percent numeric
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  actor uuid := (select auth.uid());
  selected_salon_id uuid;
begin
  if actor is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if p_base_salary is null or p_monthly_allowance is null or p_commission_percent is null
     or p_base_salary < 0 or p_monthly_allowance < 0
     or p_commission_percent < 0 or p_commission_percent > 100 then
    raise exception 'Salary and allowance must be non-negative and commission must be between 0 and 100 percent' using errcode = '22023';
  end if;

  select s.salon_id into selected_salon_id
  from public.staff s
  where s.id = p_staff_id
    and public.staff_payroll_is_owner_salon(s.salon_id)
    and s.is_active is true
    and s.deleted_at is null
    and s.employment_status = 'active'
  for update;

  if not found then
    raise exception 'Active staff member not available in your salon' using errcode = '42501';
  end if;

  update public.staff
  set base_salary = round(p_base_salary, 2),
      monthly_allowance = round(p_monthly_allowance, 2),
      commission_percent = round(p_commission_percent, 2)
  where id = p_staff_id and salon_id = selected_salon_id;

  return jsonb_build_object(
    'staffId', p_staff_id,
    'baseSalary', round(p_base_salary, 2),
    'monthlyAllowance', round(p_monthly_allowance, 2),
    'commissionPercent', round(p_commission_percent, 2)
  );
end;
$function$;

revoke all on function public.staff_payroll_update_salary(uuid, numeric, numeric, numeric) from public, anon;
grant execute on function public.staff_payroll_update_salary(uuid, numeric, numeric, numeric) to authenticated;

create or replace function public.staff_payroll_generate(
  p_salon_id uuid,
  p_period_start date,
  p_period_end date
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  actor uuid := (select auth.uid());
  run_id uuid;
  run_status text;
  staff_row record;
  sale_row record;
  payroll_id uuid;
  rate_percent numeric(5,2);
  commission_value numeric(12,2);
  commission_total numeric(12,2);
  service_sales numeric(12,2);
  product_sales numeric(12,2);
  metric_value numeric(12,2);
  incentive_value numeric(12,2);
  incentive_row record;
  base_value numeric(12,2);
  allowance_value numeric(12,2);
  gross_value numeric(12,2);
  deduction_value numeric(12,2);
  advance_value numeric(12,2);
  staff_count integer := 0;
  unmapped_count integer := 0;
  total_value numeric(12,2) := 0;
begin
  if actor is null or not public.staff_payroll_is_owner_salon(p_salon_id) then
    raise exception 'Salon owner access required' using errcode = '42501';
  end if;

  if p_period_start is null or p_period_end is null
     or p_period_start <> date_trunc('month', p_period_start)::date
     or p_period_end <> (p_period_start + interval '1 month - 1 day')::date then
    raise exception 'Payroll generation requires a complete calendar month' using errcode = '22023';
  end if;

  insert into public.staff_payout_runs(salon_id, period_start, period_end, status, total_amount)
  values (p_salon_id, p_period_start, p_period_end, 'draft', 0)
  on conflict (salon_id, period_start, period_end) do nothing;

  select r.id, r.status into run_id, run_status
  from public.staff_payout_runs r
  where r.salon_id = p_salon_id
    and r.period_start = p_period_start
    and r.period_end = p_period_end
  for update;

  if run_status <> 'draft' then
    raise exception 'This payroll run is already approved or paid and cannot be regenerated' using errcode = '55000';
  end if;

  for staff_row in
    select s.id, s.base_salary, s.monthly_allowance, s.commission_rate, s.commission_percent
    from public.staff s
    where s.salon_id = p_salon_id
      and s.is_active is true
      and s.deleted_at is null
      and s.employment_status = 'active'
    order by s.name, s.id
  loop
    staff_count := staff_count + 1;
    base_value := greatest(coalesce(staff_row.base_salary, 0), 0);
    allowance_value := greatest(coalesce(staff_row.monthly_allowance, 0), 0);
    payroll_id := null;

    insert into public.staff_payroll_records(
      staff_id, period_start, period_end, base_salary, allowances,
      gross_amount, commission_amount, incentive_amount, deductions,
      advance_deduction, net_amount, status
    )
    values (
      staff_row.id, p_period_start, p_period_end, base_value, allowance_value,
      base_value + allowance_value, 0, 0, 0, 0, base_value + allowance_value, 'draft'
    )
    on conflict (staff_id, period_start, period_end) do update
      set base_salary = excluded.base_salary,
          allowances = excluded.allowances
      where public.staff_payroll_records.status = 'draft'
    returning id into payroll_id;

    if payroll_id is null then
      raise exception 'A finalized staff payroll record already exists for this period' using errcode = '55000';
    end if;

    delete from public.staff_payroll_commissions where staff_payroll_commissions.payroll_id = payroll_id;

    commission_total := 0;
    service_sales := 0;
    product_sales := 0;

    for sale_row in
      with sales as (
        select
          'service'::text as sale_type,
          'legacy_booking'::text as source_type,
          b.id as source_id,
          b.id as booking_id,
          b.service_id as item_id,
          coalesce(nullif(b.service_name_snapshot, ''), nullif(b.service_name, ''), 'Salon service') as item_name,
          case
            when b.service_price_paise is not null then greatest(round(b.service_price_paise::numeric / 100, 2), 0)
            else greatest(coalesce(b.total_amount, 0), 0)
          end::numeric(12,2) as amount
        from public.bookings b
        where b.salon_id = p_salon_id
          and b.staff_id = staff_row.id
          and lower(coalesce(b.booking_status, b.status, '')) = 'completed'
          and coalesce(b.appointment_date, b.booking_date) between p_period_start and p_period_end

        union all

        select
          'service'::text,
          'studioflow_booking'::text,
          b.id,
          null::uuid,
          case
            when coalesce(b.payload ->> 'serviceId', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then (b.payload ->> 'serviceId')::uuid
            else null::uuid
          end,
          coalesce(nullif(b.payload ->> 'serviceName', ''), 'Salon service'),
          case
            when coalesce(b.payload ->> 'servicePrice', '') ~ '^[0-9]+([.][0-9]+)?$'
              then greatest(round((b.payload ->> 'servicePrice')::numeric, 2), 0)
            else greatest(coalesce(b.total_amount, 0), 0)
          end::numeric(12,2)
        from public.studioflow_bookings b
        join public.salons salon on salon.id = p_salon_id
        join public.organization_members om
          on om.organization_id = salon.organization_id
         and om.user_id = b.owner_id
         and om.role = 'owner'
         and om.status = 'active'
        left join public.staff_booking_stylist_mappings mapping
          on mapping.salon_id = p_salon_id
         and mapping.booking_stylist_id = b.stylist_id
        where b.status = 'completed'
          and (b.starts_at at time zone coalesce(salon.timezone, 'Asia/Kolkata'))::date
              between p_period_start and p_period_end
          and (b.stylist_id = staff_row.id::text or mapping.staff_id = staff_row.id)

        union all

        select
          'product'::text,
          'product_sale'::text,
          ps.id,
          null::uuid,
          ps.product_id,
          product.name,
          ps.net_amount::numeric(12,2)
        from public.staff_product_sales ps
        join public.staff_products product
          on product.id = ps.product_id and product.salon_id = p_salon_id
        where ps.salon_id = p_salon_id
          and ps.staff_id = staff_row.id
          and ps.status = 'completed'
          and ps.sale_date between p_period_start and p_period_end
      ),
      totals as (
        select
          sales.*,
          sum(sales.amount) over (partition by sales.sale_type) as type_period_sales,
          sum(sales.amount) over (partition by sales.sale_type, sales.item_id) as item_period_sales
        from sales
        where sales.amount > 0
      )
      select * from totals order by sale_type, source_id
    loop
      if sale_row.sale_type = 'service' then
        service_sales := service_sales + sale_row.amount;
      else
        product_sales := product_sales + sale_row.amount;
      end if;

      select rule.rate_percent into rate_percent
      from public.staff_commission_rules rule
      where rule.salon_id = p_salon_id
        and rule.is_active
        and rule.sale_type = sale_row.sale_type
        and (rule.staff_id is null or rule.staff_id = staff_row.id)
        and (rule.item_id is null or rule.item_id = sale_row.item_id)
        and rule.min_period_sales <= case
          when rule.item_id is null then sale_row.type_period_sales
          else sale_row.item_period_sales
        end
        and (rule.max_period_sales is null or
          case
            when rule.item_id is null then sale_row.type_period_sales
            else sale_row.item_period_sales
          end <= rule.max_period_sales)
      order by
        coalesce(rule.staff_id = staff_row.id, false) desc,
        (rule.item_id is not null) desc,
        rule.min_period_sales desc,
        rule.updated_at desc,
        rule.id
      limit 1;

      if not found then
        rate_percent := coalesce(staff_row.commission_percent, staff_row.commission_rate, 0);
      end if;

      commission_value := round(sale_row.amount * rate_percent / 100, 2);
      commission_total := commission_total + commission_value;

      insert into public.staff_payroll_commissions(
        payroll_id, booking_id, basis_amount, commission_amount,
        source_type, source_id, item_name_snapshot, commission_rate_percent
      )
      values (
        payroll_id,
        case when sale_row.source_type = 'legacy_booking' then sale_row.booking_id else null end,
        sale_row.amount,
        commission_value,
        sale_row.source_type,
        sale_row.source_id,
        sale_row.item_name,
        rate_percent
      );
    end loop;

    incentive_value := 0;
    -- Evaluate each metric independently. This allows a service target and a
    -- product target to both pay, without comparing unlike target values.
    for incentive_row in
      select distinct on (rule.metric_type)
        rule.metric_type, rule.target_amount, rule.reward_type, rule.reward_value
      from public.staff_incentive_rules rule
      where rule.salon_id = p_salon_id
        and rule.is_active
        and rule.period_type = 'monthly'
        and (rule.staff_id is null or rule.staff_id = staff_row.id)
        and rule.target_amount <= case rule.metric_type
          when 'service_sales' then service_sales
          when 'product_sales' then product_sales
          else service_sales + product_sales
        end
      order by rule.metric_type,
        coalesce(rule.staff_id = staff_row.id, false) desc,
        rule.target_amount desc,
        rule.updated_at desc
    loop
      metric_value := case incentive_row.metric_type
        when 'service_sales' then service_sales
        when 'product_sales' then product_sales
        else service_sales + product_sales
      end;
      incentive_value := incentive_value + case
        when incentive_row.reward_type = 'fixed' then incentive_row.reward_value
        else round(metric_value * incentive_row.reward_value / 100, 2)
      end;
    end loop;

    update public.staff_payroll_records pr
    set base_salary = base_value,
        allowances = allowance_value,
        commission_amount = commission_total,
        incentive_amount = incentive_value,
        gross_amount = base_value + allowance_value + commission_total + incentive_value,
        net_amount = greatest(
          0,
          base_value + allowance_value + commission_total + incentive_value
            - coalesce(pr.deductions, 0)
            - coalesce(pr.advance_deduction, 0)
        )
    where pr.id = payroll_id
    returning pr.gross_amount, pr.deductions, pr.advance_deduction
    into gross_value, deduction_value, advance_value;

    if coalesce(deduction_value, 0) + coalesce(advance_value, 0) > gross_value then
      raise exception 'Deductions and advance recovery exceed gross pay for one or more staff members' using errcode = '22023';
    end if;
  end loop;

  delete from public.staff_payout_items where payout_run_id = run_id;

  insert into public.staff_payout_items(
    payout_run_id, staff_id, payroll_record_id, amount, status
  )
  select run_id, pr.staff_id, pr.id, pr.net_amount, 'pending'
  from public.staff_payroll_records pr
  join public.staff s on s.id = pr.staff_id
  where s.salon_id = p_salon_id
    and s.is_active
    and s.deleted_at is null
    and s.employment_status = 'active'
    and pr.period_start = p_period_start
    and pr.period_end = p_period_end;

  select coalesce(sum(i.amount), 0)::numeric(12,2)
  into total_value
  from public.staff_payout_items i
  where i.payout_run_id = run_id;

  update public.staff_payout_runs
  set total_amount = total_value,
      status = 'draft',
      approved_by = null,
      paid_at = null
  where id = run_id;

  select count(*)::integer into unmapped_count
  from public.studioflow_bookings b
  join public.salons salon on salon.id = p_salon_id
  join public.organization_members om
    on om.organization_id = salon.organization_id
   and om.user_id = b.owner_id
   and om.role = 'owner'
   and om.status = 'active'
  where b.status = 'completed'
    and (b.starts_at at time zone coalesce(salon.timezone, 'Asia/Kolkata'))::date
        between p_period_start and p_period_end
    and not exists (
      select 1 from public.staff s
      where s.salon_id = p_salon_id
        and (
          s.id::text = b.stylist_id
          or exists (
            select 1 from public.staff_booking_stylist_mappings mapping
            where mapping.salon_id = p_salon_id
              and mapping.booking_stylist_id = b.stylist_id
              and mapping.staff_id = s.id
          )
        )
    ); 
  unmapped_count := unmapped_count + (
    select count(*)::integer
    from public.bookings b
    where b.salon_id = p_salon_id
      and lower(coalesce(b.booking_status, b.status, '')) = 'completed'
      and coalesce(b.appointment_date, b.booking_date) between p_period_start and p_period_end
      and not exists (
        select 1 from public.staff s
        where s.id = b.staff_id and s.salon_id = p_salon_id
      )
  );

  return jsonb_build_object(
    'runId', run_id,
    'periodStart', p_period_start,
    'periodEnd', p_period_end,
    'staffCount', staff_count,
    'totalAmount', total_value,
    'unmappedCompletedBookings', unmapped_count,
    'status', 'draft'
  );
end;
$function$;

revoke all on function public.staff_payroll_generate(uuid, date, date) from public, anon;
grant execute on function public.staff_payroll_generate(uuid, date, date) to authenticated;

create or replace function public.staff_payroll_adjustments(
  p_record_id uuid,
  p_deductions numeric,
  p_advance_deduction numeric
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  actor uuid := (select auth.uid());
  payroll_row public.staff_payroll_records;
begin
  if actor is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;

  select pr.* into payroll_row
  from public.staff_payroll_records pr
  join public.staff s on s.id = pr.staff_id
  where pr.id = p_record_id
    and public.staff_payroll_is_owner_salon(s.salon_id)
  for update of pr;

  if not found then
    raise exception 'Payroll record unavailable' using errcode = '42501';
  end if;
  if payroll_row.status <> 'draft' then
    raise exception 'Only draft payroll records can be adjusted' using errcode = '55000';
  end if;
  if p_deductions is null or p_advance_deduction is null
     or p_deductions < 0 or p_advance_deduction < 0
     or p_deductions + p_advance_deduction > payroll_row.gross_amount then
    raise exception 'Deductions and advance recovery must be non-negative and cannot exceed gross pay' using errcode = '22023';
  end if;

  update public.staff_payroll_records
  set deductions = round(p_deductions, 2),
      advance_deduction = round(p_advance_deduction, 2)
  where id = p_record_id;

  return jsonb_build_object(
    'recordId', p_record_id,
    'deductions', round(p_deductions, 2),
    'advanceDeduction', round(p_advance_deduction, 2)
  );
end;
$function$;

revoke all on function public.staff_payroll_adjustments(uuid, numeric, numeric) from public, anon;
grant execute on function public.staff_payroll_adjustments(uuid, numeric, numeric) to authenticated;

create or replace function public.staff_payroll_set_status(
  p_run_id uuid,
  p_action text,
  p_payment_reference text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  actor uuid := (select auth.uid());
  payroll_run public.staff_payout_runs;
begin
  if actor is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;

  select * into payroll_run
  from public.staff_payout_runs r
  where r.id = p_run_id
  for update;

  if payroll_run.id is null or not public.staff_payroll_is_owner_salon(payroll_run.salon_id) then
    raise exception 'Payroll run unavailable' using errcode = '42501';
  end if;

  if p_action = 'approve' then
    if payroll_run.status <> 'draft' then
      raise exception 'Only draft payroll can be approved' using errcode = '55000';
    end if;
    if exists (
      select 1
      from public.studioflow_bookings b
      join public.salons salon on salon.id = payroll_run.salon_id
      join public.organization_members om
        on om.organization_id = salon.organization_id
       and om.user_id = b.owner_id
       and om.role = 'owner'
       and om.status = 'active'
      where b.status = 'completed'
        and (b.starts_at at time zone coalesce(salon.timezone, 'Asia/Kolkata'))::date
            between payroll_run.period_start and payroll_run.period_end
        and not exists (
          select 1 from public.staff s
          where s.salon_id = payroll_run.salon_id
            and (
              s.id::text = b.stylist_id
              or exists (
                select 1 from public.staff_booking_stylist_mappings mapping
                where mapping.salon_id = payroll_run.salon_id
                  and mapping.booking_stylist_id = b.stylist_id
                  and mapping.staff_id = s.id
              )
            )
        )
    ) or exists (
      select 1
      from public.bookings b
      where b.salon_id = payroll_run.salon_id
        and lower(coalesce(b.booking_status, b.status, '')) = 'completed'
        and coalesce(b.appointment_date, b.booking_date)
            between payroll_run.period_start and payroll_run.period_end
        and not exists (
          select 1 from public.staff s
          where s.id = b.staff_id and s.salon_id = payroll_run.salon_id
        )
    ) then
      raise exception 'Payroll approval blocked: map every completed booking to an active salon staff member and regenerate the draft' using errcode = '55000';
    end if;
    update public.staff_payout_runs
    set status = 'approved', approved_by = actor
    where id = p_run_id;
    update public.staff_payout_items
    set status = 'approved'
    where payout_run_id = p_run_id;
    update public.staff_payroll_records pr
    set status = 'approved', approved_by = actor
    where pr.id in (
      select i.payroll_record_id
      from public.staff_payout_items i
      where i.payout_run_id = p_run_id and i.payroll_record_id is not null
    );
  elsif p_action = 'mark_paid' then
    if payroll_run.status <> 'approved' then
      raise exception 'Approve the payroll run before marking it paid' using errcode = '55000';
    end if;
    if char_length(btrim(coalesce(p_payment_reference, ''))) < 3
       or char_length(btrim(coalesce(p_payment_reference, ''))) > 120 then
      raise exception 'Enter the bank / UPI batch reference after making the payments' using errcode = '22023';
    end if;
    update public.staff_payout_runs
    set status = 'paid', paid_at = now()
    where id = p_run_id;
    update public.staff_payout_items
    set status = 'paid',
        payment_reference = btrim(p_payment_reference),
        paid_at = now()
    where payout_run_id = p_run_id;
    update public.staff_payroll_records pr
    set status = 'paid', paid_at = now()
    where pr.id in (
      select i.payroll_record_id
      from public.staff_payout_items i
      where i.payout_run_id = p_run_id and i.payroll_record_id is not null
    );
  else
    raise exception 'Invalid payroll action' using errcode = '22023';
  end if;

  return jsonb_build_object('runId', p_run_id, 'status', case when p_action = 'approve' then 'approved' else 'paid' end);
end;
$function$;

revoke all on function public.staff_payroll_set_status(uuid, text, text) from public, anon;
grant execute on function public.staff_payroll_set_status(uuid, text, text) to authenticated;

comment on table public.staff_products is
  'Commission-only salon product catalogue. Product-sale entries do not decrement studioflow_branch_inventory stock.';
comment on table public.staff_product_sales is
  'Audited product-sale register used as the source for product commission. Correct mistakes by voiding and re-entering.';
comment on table public.staff_commission_rules is
  'Monthly commission slabs. The highest matching threshold is applied to all eligible sales in the selected item scope for the payroll period.';
comment on table public.staff_incentive_rules is
  'Monthly sales-target incentives. The highest matching achieved target is paid once per staff member and metric.';
comment on function public.staff_payroll_generate(uuid, date, date) is
  'Generates a draft monthly payroll run from completed salon bookings and completed product-sale entries. Does not initiate bank or UPI transfers.';

commit;
