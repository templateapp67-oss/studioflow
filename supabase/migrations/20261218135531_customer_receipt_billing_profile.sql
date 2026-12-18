begin;

create schema if not exists studioflow_commercial;
grant usage on schema studioflow_commercial to service_role;

-- One authoritative issuer profile for booking tax invoices and receipt identity.
create table if not exists studioflow_commercial.billing_profiles (
  owner_id uuid primary key references public.studioflow_accounts(user_id) on delete cascade,
  legal_name text not null,
  gstin text,
  billing_address text not null,
  state_code text not null,
  postal_code text not null,
  updated_at timestamptz not null default now(),
  constraint billing_profiles_legal_name_check check (char_length(btrim(legal_name)) between 2 and 180),
  constraint billing_profiles_address_check check (char_length(btrim(billing_address)) between 5 and 1000),
  constraint billing_profiles_state_check check (state_code ~ '^[0-9]{2}$'),
  constraint billing_profiles_postal_check check (postal_code ~ '^[1-9][0-9]{5}$'),
  constraint billing_profiles_gstin_check check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  constraint billing_profiles_gstin_state_check check (gstin is null or left(gstin, 2) = state_code)
);

alter table studioflow_commercial.billing_profiles enable row level security;
revoke all on studioflow_commercial.billing_profiles from public, anon, authenticated, service_role;
grant all on studioflow_commercial.billing_profiles to service_role;
drop policy if exists billing_profiles_service_access on studioflow_commercial.billing_profiles;
create policy billing_profiles_service_access on studioflow_commercial.billing_profiles
  for all to service_role using (true) with check (true);

commit;
