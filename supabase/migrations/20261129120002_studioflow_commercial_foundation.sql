begin;

-- The public pricing catalogue is presentation. Versioned commercial records
-- live here and reference the existing StudioFlow workspace and booking IDs.
create schema studioflow_commercial;
revoke all on schema studioflow_commercial from public, anon, authenticated, service_role;
grant usage on schema studioflow_commercial to service_role;

create table studioflow_commercial.plan_versions (
  id uuid primary key default gen_random_uuid(),
  plan_key text not null check (plan_key ~ '^[a-z][a-z0-9_-]{0,63}$'),
  version integer not null check (version > 0),
  billing_period text not null check (billing_period in ('trial', 'days_30', 'annual', 'partner', 'custom', 'legacy')),
  catalogue_plan_id uuid references public.pricing_plans(id),
  currency text not null default 'INR' check (currency = 'INR'),
  price_paise bigint check (price_paise >= 0),
  entitlements jsonb not null check (jsonb_typeof(entitlements) = 'object'),
  created_at timestamptz not null default now(),
  unique (plan_key, version, billing_period),
  check (case
    when billing_period in ('trial', 'partner') then price_paise is not distinct from 0
    when billing_period in ('days_30', 'annual') then price_paise is not null and price_paise > 0
    else true
  end)
);

create table studioflow_commercial.policy_versions (
  id uuid primary key default gen_random_uuid(),
  policy_key text not null check (policy_key ~ '^[a-z][a-z0-9_-]{0,63}$'),
  version integer not null check (version > 0),
  approval_ref text not null check (length(btrim(approval_ref)) between 1 and 300),
  rules jsonb not null check (jsonb_typeof(rules) = 'object'),
  created_at timestamptz not null default now(),
  unique (policy_key, version)
);

create table studioflow_commercial.workspace_terms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.studioflow_accounts(user_id),
  plan_version_id uuid not null references studioflow_commercial.plan_versions(id),
  policy_version_id uuid not null references studioflow_commercial.policy_versions(id),
  starts_at timestamptz not null check (isfinite(starts_at)),
  ends_at timestamptz check (ends_at is null or (isfinite(ends_at) and ends_at > starts_at)),
  request_key text not null check (length(btrim(request_key)) between 1 and 200),
  created_at timestamptz not null default now(),
  unique (owner_id, request_key),
  unique (owner_id, starts_at),
  unique (id, owner_id)
);

-- Later billing code can append a replacement period for an upgrade.
-- Choose the latest effective term before checking its expiry so old
-- entitlements never reactivate when the replacement term ends.
create function studioflow_commercial.active_workspace_term(
  p_owner_id uuid, p_at timestamptz
) returns setof studioflow_commercial.workspace_terms
language sql stable security invoker set search_path = '' as $$
  select t.*
  from (
    select *
    from studioflow_commercial.workspace_terms
    where owner_id = p_owner_id and starts_at <= p_at
    order by starts_at desc
    limit 1
  ) t
  where t.ends_at is null or t.ends_at > p_at;
$$;

create table studioflow_commercial.booking_snapshots (
  booking_id uuid primary key references public.studioflow_bookings(id),
  owner_id uuid not null references public.studioflow_accounts(user_id),
  workspace_term_id uuid,
  policy_version_id uuid not null references studioflow_commercial.policy_versions(id),
  collection_method text not null check (collection_method in ('provider', 'owner_qr', 'venue', 'free')),
  currency text not null default 'INR' check (currency = 'INR'),
  total_paise bigint not null check (total_paise >= 0),
  advance_paise bigint not null check (advance_paise between 0 and total_paise),
  owner_advance_paise bigint not null default 0 check (owner_advance_paise between 0 and advance_paise),
  platform_advance_paise bigint not null default 0 check (platform_advance_paise between 0 and advance_paise - owner_advance_paise),
  created_at timestamptz not null default now(),
  foreign key (workspace_term_id, owner_id) references studioflow_commercial.workspace_terms(id, owner_id),
  check (collection_method = 'provider' or (owner_advance_paise = 0 and platform_advance_paise = 0)),
  check (collection_method <> 'venue' or advance_paise = 0),
  check ((collection_method = 'free') = (total_paise = 0))
);

-- The existing order, failed attempt and refund ledgers own booking payment
-- state. Subscription payments are a distinct new commercial event stream.
create table studioflow_commercial.subscription_payment_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.studioflow_accounts(user_id),
  workspace_term_id uuid not null,
  provider text not null check (provider ~ '^[a-z][a-z0-9_-]{0,31}$'),
  provider_reference text not null check (length(btrim(provider_reference)) between 1 and 200),
  entry_kind text not null check (entry_kind in ('capture', 'refund')),
  amount_paise bigint not null check (amount_paise > 0),
  currency text not null default 'INR' check (currency = 'INR'),
  capture_id uuid,
  verified_at timestamptz not null check (isfinite(verified_at)),
  recorded_at timestamptz not null default now(),
  unique (provider, entry_kind, provider_reference),
  unique (id, owner_id, workspace_term_id, provider),
  foreign key (workspace_term_id, owner_id) references studioflow_commercial.workspace_terms(id, owner_id),
  foreign key (capture_id, owner_id, workspace_term_id, provider)
    references studioflow_commercial.subscription_payment_events(id, owner_id, workspace_term_id, provider),
  check ((entry_kind = 'refund') = (capture_id is not null))
);
create index subscription_payment_capture_idx
  on studioflow_commercial.subscription_payment_events(capture_id) where capture_id is not null;

create table studioflow_commercial.earnings_entries (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references studioflow_commercial.booking_snapshots(booking_id),
  beneficiary text not null check (beneficiary in ('owner', 'platform')),
  entry_kind text not null check (entry_kind in ('allocation', 'reversal')),
  amount_paise bigint not null check (amount_paise > 0),
  allocation_id uuid,
  provider_refund_id text references public.studioflow_refund_events(provider_refund_id),
  recorded_at timestamptz not null default now(),
  unique (id, booking_id, beneficiary),
  foreign key (allocation_id, booking_id, beneficiary)
    references studioflow_commercial.earnings_entries(id, booking_id, beneficiary),
  check ((entry_kind = 'reversal') = (allocation_id is not null)),
  check ((entry_kind = 'reversal') = (provider_refund_id is not null))
);
create unique index earnings_allocation_once
  on studioflow_commercial.earnings_entries(booking_id, beneficiary) where entry_kind = 'allocation';
create unique index earnings_refund_once
  on studioflow_commercial.earnings_entries(provider_refund_id, beneficiary) where provider_refund_id is not null;
create index earnings_allocation_idx
  on studioflow_commercial.earnings_entries(allocation_id) where allocation_id is not null;
create index earnings_booking_idx on studioflow_commercial.earnings_entries(booking_id);

create table studioflow_commercial.consent_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.studioflow_accounts(user_id),
  actor_id uuid not null,
  policy_version_id uuid not null references studioflow_commercial.policy_versions(id),
  purpose text not null check (purpose ~ '^[a-z][a-z0-9_-]{0,63}$'),
  action text not null check (action in ('granted', 'withdrawn')),
  request_key text not null check (length(btrim(request_key)) between 1 and 200),
  recorded_at timestamptz not null default now(),
  unique (owner_id, request_key)
);
create index consent_workspace_purpose_idx
  on studioflow_commercial.consent_events(owner_id, actor_id, purpose, recorded_at desc);

create table studioflow_commercial.audit_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.studioflow_accounts(user_id),
  actor_id uuid,
  event_type text not null check (event_type ~ '^[a-z][a-z0-9_.-]{0,95}$'),
  subject_id uuid,
  request_key text not null check (length(btrim(request_key)) between 1 and 200),
  recorded_at timestamptz not null default now(),
  unique (owner_id, request_key)
);
create index audit_workspace_time_idx on studioflow_commercial.audit_events(owner_id, recorded_at desc);

create function studioflow_commercial.reject_history_changes() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  raise exception 'Commercial history is append-only' using errcode = '55000';
end;
$$;

create function studioflow_commercial.check_booking_snapshot() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  booking_owner uuid;
begin
  select b.owner_id into booking_owner
  from public.studioflow_bookings b where b.id = new.booking_id for share;
  if booking_owner is distinct from new.owner_id then
    raise exception 'Booking does not belong to the specified workspace' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger validate_booking_snapshot before insert on studioflow_commercial.booking_snapshots
for each row execute function studioflow_commercial.check_booking_snapshot();

create function studioflow_commercial.check_subscription_refund() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  capture studioflow_commercial.subscription_payment_events%rowtype;
  refunded numeric;
begin
  if new.entry_kind <> 'refund' then return new; end if;
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Refund posting requires read committed isolation' using errcode = '25001';
  end if;

  select * into capture from studioflow_commercial.subscription_payment_events
  where id = new.capture_id for no key update;
  if capture.entry_kind is distinct from 'capture' or new.verified_at < capture.verified_at then
    raise exception 'Refund must follow a verified capture' using errcode = '23514';
  end if;
  select coalesce(sum(e.amount_paise), 0) into refunded
  from studioflow_commercial.subscription_payment_events e
  where e.capture_id = capture.id and e.provider_reference <> new.provider_reference;
  if refunded + new.amount_paise > capture.amount_paise then
    raise exception 'Subscription refunds exceed captured amount' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger validate_subscription_refund before insert on studioflow_commercial.subscription_payment_events
for each row execute function studioflow_commercial.check_subscription_refund();

create function studioflow_commercial.check_earnings_entry() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  supported_amount bigint;
  provider_refund_amount bigint;
  reversed numeric;
  refund_allocated numeric;
begin
  if new.entry_kind = 'allocation' then
    select case new.beneficiary when 'owner' then s.owner_advance_paise else s.platform_advance_paise end
      into supported_amount
    from studioflow_commercial.booking_snapshots s
    join public.studioflow_payment_orders o using (booking_id)
    join public.studioflow_bookings b on b.id = s.booking_id and b.owner_id = s.owner_id
    where s.booking_id = new.booking_id and s.collection_method = 'provider'
      and o.amount_paise = s.advance_paise and o.verified_at is not null and o.payment_id is not null
      and o.status = 'captured'
    for share of o;
    if new.amount_paise is distinct from supported_amount then
      raise exception 'Earnings must match the verified booking allocation' using errcode = '23514';
    end if;
    return new;
  end if;

  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Earnings reversal requires read committed isolation' using errcode = '25001';
  end if;
  -- Serialize all reversals against the same payment and all deductions from
  -- one allocation. Lock order is refund record first, then allocation.
  select r.amount_paise into provider_refund_amount
  from public.studioflow_refund_events r
  join public.studioflow_payment_orders o on o.order_id = r.order_id and o.payment_id = r.payment_id
  where r.provider_refund_id = new.provider_refund_id and r.status = 'processed'
    and o.booking_id = new.booking_id
  for no key update of r;
  select a.amount_paise into supported_amount from studioflow_commercial.earnings_entries a
  where a.id = new.allocation_id and a.entry_kind = 'allocation' for no key update;

  select coalesce(sum(e.amount_paise), 0) into reversed
  from studioflow_commercial.earnings_entries e
  where e.allocation_id = new.allocation_id and e.provider_refund_id <> new.provider_refund_id;
  select coalesce(sum(e.amount_paise), 0) into refund_allocated
  from studioflow_commercial.earnings_entries e
  where e.provider_refund_id = new.provider_refund_id and e.beneficiary <> new.beneficiary;
  if supported_amount is null or provider_refund_amount is null
     or reversed + new.amount_paise > supported_amount
     or refund_allocated + new.amount_paise > provider_refund_amount then
    raise exception 'Reversal exceeds a verified refund or its original allocation' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger validate_earnings_entry before insert on studioflow_commercial.earnings_entries
for each row execute function studioflow_commercial.check_earnings_entry();

do $$
declare table_name text;
begin
  foreach table_name in array array[
    'plan_versions', 'policy_versions', 'workspace_terms', 'booking_snapshots',
    'subscription_payment_events', 'earnings_entries', 'consent_events', 'audit_events'
  ] loop
    execute format('alter table studioflow_commercial.%I enable row level security', table_name);
    execute format('revoke all on studioflow_commercial.%I from public, anon, authenticated, service_role', table_name);
    execute format('grant select, insert on studioflow_commercial.%I to service_role', table_name);
    execute format('create policy commercial_service_access on studioflow_commercial.%I for all to service_role using (true) with check (true)', table_name);
    execute format('create trigger prevent_history_change before update or delete or truncate on studioflow_commercial.%I for each statement execute function studioflow_commercial.reject_history_changes()', table_name);
  end loop;
end;
$$;

revoke all on all functions in schema studioflow_commercial from public, anon, authenticated, service_role;
grant execute on function studioflow_commercial.active_workspace_term(uuid, timestamptz) to service_role;

commit;
