-- Complete reconciliation for shared tables that were manually created
-- ahead of the migration ledger. Safe after the original 20261202122000 file
-- and safe on an already-reconciled database.
begin;

alter table public.studioflow_customer_preferences
  alter column customer_id set default auth.uid();

do $constraints$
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

  -- Early staging runs had an unnamed duplicate of the named refunded-amount
  -- check. Keep exactly the production catalog object and its same predicate.
  if exists (
    select 1 from pg_constraint
    where conrelid='public.studioflow_payment_orders'::regclass
      and conname='studioflow_payment_orders_check'
      and pg_get_constraintdef(oid) =
        'CHECK (((refunded_amount_paise >= 0) AND (refunded_amount_paise <= amount_paise)))'
  ) then
    alter table public.studioflow_payment_orders
      drop constraint studioflow_payment_orders_check;
  end if;
end
$constraints$;

create index if not exists studioflow_customer_reward_claims_customer_owner
  on public.studioflow_customer_reward_claims(customer_id, owner_id, created_at desc);
create index if not exists studioflow_customer_reward_claims_owner
  on public.studioflow_customer_reward_claims(owner_id, created_at desc);
create unique index if not exists studioflow_payment_orders_payment_link_id_uidx
  on public.studioflow_payment_orders(payment_link_id)
  where payment_link_id is not null;

-- The live shared payment-order table is a service-role-owned operational ledger.
revoke all on table public.studioflow_payment_orders
  from public, anon, authenticated, service_role;
grant all on table public.studioflow_payment_orders to service_role;

commit;
