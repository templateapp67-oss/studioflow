begin;

-- Expense management is owner-scoped and stores a simple INR record only.
-- It is not an accounting, GST, tax-deductibility, or receipt-document system.
create or replace function studioflow_commercial.plan_access(p_plan text)
returns jsonb
language sql
immutable
set search_path to ''
as $function$
  select jsonb_build_object(
    'staff', jsonb_build_object(
      'maximum', case p_plan when 'lite' then 3 when 'grow' then 7 when 'standard' then 14 when 'premium' then 2147483647 else 0 end,
      'unlimited', p_plan = 'premium'
    ),
    'features', (
      select jsonb_object_agg(feature, levels[case p_plan when 'lite' then 2 when 'grow' then 3 when 'standard' then 4 when 'premium' then 5 else 1 end])
      from (values
        ('marketplace-listing', array['included','included','included','included','included']),
        ('business-profile', array['included','included','included','included','included']),
        ('white-label-website', array[null,'included','included','included','included']),
        ('template-choices', array[null,'included','included','included','included']),
        ('appointment-booking', array['limited','included','included','included','included']),
        ('crm', array['basic','basic','included','advanced','advanced']),
        ('customer-reviews', array['included','included','included','included','included']),
        ('pos', array[null,'basic','included','included','included']),
        ('inventory', array[null,null,'included','included','included']),
        ('attendance', array[null,null,'included','included','included']),
        ('payroll', array[null,null,'basic','included','included']),
        ('memberships', array[null,null,'included','included','included']),
        ('coupons', array[null,'basic','included','included','included']),
        ('whatsapp-reminders', array[null,null,'basic','included','included']),
        ('whatsapp-api', array[null,null,null,'included','included']),
        ('ai-offer', array[null,null,'limited','included','included']),
        ('ai-poster', array[null,null,'limited','included','included']),
        ('ai-business-assistant', array[null,null,null,'included','advanced']),
        ('retention', array[null,null,'basic','included','advanced']),
        ('analytics', array[null,'basic','included','advanced','advanced']),
        ('custom-domain', array[null,null,'included','included','included']),
        ('multi-staff-services', array[null,null,null,'included','included']),
        ('branches', array[null,null,null,'add-on','included']),
        ('security', array['included','included','included','included','included']),
        ('advanced-security-reports', array[null,null,null,'included','included']),
        ('priority-support', array[null,null,null,'included','included']),
        ('expenses', array[null,null,'included','included','included'])
      ) as matrix(feature, levels)
    )
  );
$function$;

create table if not exists public.studioflow_owner_expenses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.studioflow_accounts(user_id) on delete cascade,
  expense_date date not null,
  category text not null check (category in (
    'Rent', 'Staff and contractors', 'Products and supplies', 'Utilities',
    'Marketing', 'Maintenance', 'Transport', 'Other'
  )),
  merchant text not null default '' check (char_length(merchant) <= 120),
  description text not null default '' check (char_length(description) <= 500),
  amount_paise bigint not null check (amount_paise between 1 and 99999999999),
  created_at timestamptz not null default now()
);

create index if not exists studioflow_owner_expenses_owner_date_idx
  on public.studioflow_owner_expenses(owner_id, expense_date desc, created_at desc);

alter table public.studioflow_owner_expenses enable row level security;

drop policy if exists studioflow_owner_expenses_owner_access on public.studioflow_owner_expenses;
create policy studioflow_owner_expenses_owner_access
  on public.studioflow_owner_expenses
  for all to authenticated
  using (
    owner_id = (select auth.uid())
    and exists (select 1 from public.studioflow_accounts a where a.user_id = (select auth.uid()))
  )
  with check (
    owner_id = (select auth.uid())
    and exists (select 1 from public.studioflow_accounts a where a.user_id = (select auth.uid()))
  );

revoke all on public.studioflow_owner_expenses from public, anon, authenticated;
grant select, insert, update, delete on public.studioflow_owner_expenses to authenticated;

create or replace function studioflow_commercial.enforce_owner_expense_plan_access()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if auth.uid() is null or new.owner_id <> auth.uid() then
    raise exception 'EXPENSE_OWNER_ACCESS_DENIED' using errcode = '42501';
  end if;
  perform studioflow_commercial.assert_plan_feature(new.owner_id, 'expenses');
  return new;
end;
$function$;

drop trigger if exists enforce_owner_expense_plan_access on public.studioflow_owner_expenses;
create trigger enforce_owner_expense_plan_access
before insert or update on public.studioflow_owner_expenses
for each row execute function studioflow_commercial.enforce_owner_expense_plan_access();

revoke all on function studioflow_commercial.enforce_owner_expense_plan_access() from public, anon, authenticated;

create or replace function public.studioflow_owner_has_expense_access()
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  actor uuid := auth.uid();
begin
  if actor is null or not exists (
    select 1 from public.studioflow_accounts a where a.user_id = actor
  ) then
    return false;
  end if;

  begin
    perform studioflow_commercial.assert_plan_feature(actor, 'expenses');
    return true;
  exception when insufficient_privilege then
    return false;
  end;
end;
$function$;

revoke all on function public.studioflow_owner_has_expense_access() from public, anon;
grant execute on function public.studioflow_owner_has_expense_access() to authenticated;

commit;
