begin;

-- The navigation and every table operation share the caller's current plan.
-- Use the effective term resolver so trials and downgrades follow billing.
create function public.studioflow_can_manage_expenses()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.studioflow_is_salon_owner((select auth.uid())) and exists (
    select 1
    from studioflow_commercial.active_workspace_term((select auth.uid()), now()) term
    join studioflow_commercial.plan_versions plan on plan.id = term.plan_version_id
    where plan.plan_key in ('grow', 'standard', 'premium')
  );
$$;
revoke all on function public.studioflow_can_manage_expenses() from public, anon;
grant execute on function public.studioflow_can_manage_expenses() to authenticated;

create table public.studioflow_expenses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.studioflow_accounts(user_id) on delete cascade,
  branch_id uuid,
  category text not null check (category in ('rent', 'utilities', 'supplies', 'payroll', 'marketing', 'maintenance', 'other')),
  amount_paise bigint not null check (amount_paise between 1 and 999999999999),
  payment_method text not null check (payment_method in ('cash', 'upi', 'card', 'bank_transfer', 'other')),
  expense_date date not null check (expense_date between date '0001-01-01' and date '9999-12-31'),
  notes text not null default '' check (char_length(notes) <= 1000),
  receipt_reference text not null default '' check (char_length(receipt_reference) <= 250),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  foreign key (owner_id, branch_id) references public.branches(site_id, id)
);
create index studioflow_expenses_owner_date_idx on public.studioflow_expenses(owner_id, expense_date desc, id desc);
create index studioflow_expenses_branch_date_idx on public.studioflow_expenses(owner_id, branch_id, expense_date desc, id desc);

create function studioflow_commercial.bump_expense_revision()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.revision := old.revision + 1;
  return new;
end;
$$;
revoke all on function studioflow_commercial.bump_expense_revision() from public, anon, authenticated;
create trigger studioflow_expense_revision before update on public.studioflow_expenses
  for each row execute function studioflow_commercial.bump_expense_revision();

alter table public.studioflow_expenses enable row level security;
revoke all on public.studioflow_expenses from public, anon, authenticated;
grant select, delete on public.studioflow_expenses to authenticated;
grant insert (owner_id, branch_id, category, amount_paise, payment_method, expense_date, notes, receipt_reference),
  update (branch_id, category, amount_paise, payment_method, expense_date, notes, receipt_reference)
  on public.studioflow_expenses to authenticated;

create policy studioflow_expense_owner_access on public.studioflow_expenses for all to authenticated
  using (owner_id = (select auth.uid()) and (select public.studioflow_can_manage_expenses()))
  with check (owner_id = (select auth.uid()) and (select public.studioflow_can_manage_expenses()));

commit;
