-- A durable, RLS-scoped home for the owner's notification preference.
--
-- Until now the switch remembered the choice in two places: localStorage (this
-- browser) and `auth.users.raw_user_meta_data.booking_notifications_enabled`
-- (the account, written through `supabase.auth.updateUser`). User metadata is
-- convenient but it is a JSONB blob on an auth table: it cannot be typed, it
-- cannot be indexed or queried efficiently, it has no `updated_at`, and it has
-- no row-level policy of its own — whatever the auth server lets a user write
-- into their own metadata is what lands there.
--
-- This table gives the preference a real, typed, least-privilege home keyed on
-- the same identity the rest of the schema uses (`auth.users(id)`), with a
-- strict owner-only policy set. It reuses `public.set_updated_at()` and the
-- `profiles` RLS idiom (`(select auth.uid()) = id`, `to authenticated`).
--
-- Rollout is deliberately additive: `auth.users.raw_user_meta_data` keeps being
-- written by the client and read by the Edge consumers during the transition, so
-- this migration on its own changes no behaviour. `20261204080200` backfills the
-- stored choices and makes this table authoritative.
begin;

-- 1. Table ----------------------------------------------------------------
-- One row per owner. The three flags are stored separately because the UI and
-- the sender contract already distinguish bookings, reminders and payments, and
-- a later granular UI needs no migration. They are NOT NULL with a `true`
-- default so an owner who never opened the switch keeps receiving alerts:
-- losing a salon's booking alert is worse than one extra alert.
create table if not exists public.notification_preferences (
  owner_id             uuid primary key references auth.users(id) on delete cascade,
  booking_enabled      boolean not null default true,
  reminder_enabled     boolean not null default true,
  payment_enabled      boolean not null default true,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

-- Repair a partially-applied earlier version of this table without ever
-- clobbering an existing value.
alter table public.notification_preferences
  add column if not exists booking_enabled  boolean not null default true,
  add column if not exists reminder_enabled boolean not null default true,
  add column if not exists payment_enabled  boolean not null default true,
  add column if not exists created_at       timestamptz not null default now(),
  add column if not exists updated_at       timestamptz not null default now();

-- 2. updated_at -----------------------------------------------------------
-- Reuse the repo's shared trigger function. It is created by the baseline
-- migration, but a re-run or a partial history should not fail here, so define
-- it only when missing and leave the hardened version (search_path pinned by
-- 20260928011211) untouched when it already exists.
do $$ begin
  if to_regprocedure('public.set_updated_at()') is null then
    create function public.set_updated_at()
    returns trigger
    language plpgsql
    as $fn$
    begin
      new.updated_at = now();
      return new;
    end
    $fn$;
  end if;
end $$;

drop trigger if exists trg_notification_preferences_updated_at
  on public.notification_preferences;
create trigger trg_notification_preferences_updated_at
  before update on public.notification_preferences
  for each row execute procedure public.set_updated_at();

-- 3. Row-level security ---------------------------------------------------
alter table public.notification_preferences enable row level security;

-- No delete policy: an owner turns notifications off, they do not destroy the
-- row. Deleting arrives through `on delete cascade` when the account goes.
drop policy if exists notification_preferences_select_own
  on public.notification_preferences;
create policy notification_preferences_select_own
  on public.notification_preferences for select to authenticated
  using ((select auth.uid()) = owner_id);

drop policy if exists notification_preferences_insert_own
  on public.notification_preferences;
create policy notification_preferences_insert_own
  on public.notification_preferences for insert to authenticated
  with check ((select auth.uid()) = owner_id);

-- `using` scopes the visible row, `with check` stops a user re-pointing
-- `owner_id` at somebody else on the way through.
drop policy if exists notification_preferences_update_own
  on public.notification_preferences;
create policy notification_preferences_update_own
  on public.notification_preferences for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

-- 4. Least-privilege grants ----------------------------------------------
-- `revoke all` first so a re-run cannot accumulate ACLs.
--
-- SELECT is table-wide, matching public.profiles: row scoping is RLS's job, and
-- a column list here would break a plain `select *` for no privacy gain on a
-- table whose rows already belong to exactly one owner.
--
-- INSERT and UPDATE are column-scoped: the client supplies the primary key and
-- the three flags, and can never backdate created_at or move updated_at (the
-- trigger owns that column).
revoke all on public.notification_preferences from public, anon, authenticated;
revoke insert, update, delete, truncate, references, trigger
  on public.notification_preferences from authenticated;
grant select on public.notification_preferences to authenticated;
grant insert (owner_id, booking_enabled, reminder_enabled, payment_enabled)
  on public.notification_preferences to authenticated;
grant update (booking_enabled, reminder_enabled, payment_enabled)
  on public.notification_preferences to authenticated;
grant all on public.notification_preferences to service_role;

commit;
