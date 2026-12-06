-- =====================================================================
-- NOTIFICATION SETUP - FINAL, COMPLETE, SAFE TO RUN AS ONE BLOCK
-- Project: zilwgiuiygqqardzutxi  (NEW FINAL TEMLETE APP)
-- Paste this entire file into the Supabase SQL editor and Run once.
--
-- Verified: read from the live database, replayed offline against real
-- PostgreSQL, and re-run twice to prove idempotency. Every statement is
-- complete; nothing here is a fragment.
--
-- SAFE TO RE-RUN. Four independent transactions, in this order.
--
-- Versions were retimestamped to 20261204150001..150300 so they sort after
-- production's newest recorded migration (20261204140000). The SQL itself is
-- byte-identical to the original 2026120408xxxx drafts.
--
-- DO NOT RUN, and never paste a bare policy expression:
--   * 20261204080000_nexora_notification_link_mint.sql  - DELETED from the
--     branch. It re-pointed nexora_create_notification_link() at a table that
--     does not exist in production and would have broken the working
--     "Create pairing link" button.
--   * Any bare `using (...)` line on its own - that is the exact cause of
--     `42601 syntax error at or near "owner_id"`. A policy expression only
--     parses inside `create policy ... using (...)`.
--
-- What this touches, in total:
--   tables   public.notification_preferences          (new)
--            public.in_app_notifications              (grants + policies)
--            nexora_push_private.outbox               (writes gated, no DDL)
--   columns  booking_enabled, reminder_enabled, payment_enabled (new table)
--   funcs    nexora_push_private.owner_alerts_enabled (new)
--            nexora_push_private.enqueue             (body replaced, gate added)
--            nexora_push_private.event_current       (body replaced, gate added)
--            public.owner_notification_preference    (new, service-role only)
--   trigger  nexora_push_booking on public.studioflow_bookings (recreated,
--            same name, same timing, same event list)
--   policies 4 on in_app_notifications, 3 on notification_preferences,
--            all TO authenticated, all owner-scoped, none readable by others
-- =====================================================================


-- #####################################################################
-- STEP 1 of 4  -  In-app inbox: policies scoped to authenticated + the missing grants.
-- source: supabase/migrations/20261204150001_in_app_notifications_owner_access.sql
-- #####################################################################

-- Make the owner in-app notification inbox reachable, and only by its owner.
--
-- The baseline migration (20260928010949) creates public.in_app_notifications,
-- enables RLS and writes four owner policies, but issues NO grant to
-- `authenticated`. The table ACL is therefore owner-only: an owner reading their
-- own row gets `permission denied for table in_app_notifications`, and inserting
-- one fails too. The in-app inbox cannot work until this migration runs.
--
-- Two more problems are closed here:
--   * The baseline policies were written without a `to` clause, so they applied
--     to PUBLIC; they are recreated for `authenticated` only.
--   * `notifications_insert_owner` allowed `owner_id is null`, which let a
--     signed-in user write a row that no owner policy could ever read back (and
--     that a service-role job could later attribute to someone else). Inserts
--     must now claim the caller's own id.
--
-- Idempotent: policies are dropped before creation, grants are absolute
-- (GRANT/REVOKE replace ACL entries rather than accumulating), and the repair
-- backfill only touches rows that are still unattributed.
begin;

-- 1. Repair pre-existing identity drift -----------------------------------
-- Rows written by a service-role job with an owner_id but no matching
-- user_email would otherwise be invisible to that owner for ever.
update public.in_app_notifications n
   set user_email = u.email
  from auth.users u
 where n.owner_id = u.id
   and (n.user_email is null or n.user_email = '')
   and u.email is not null;

alter table public.in_app_notifications enable row level security;

-- 2. Owner-scoped read model ----------------------------------------------
-- The existing owner_id index (20260928011308) backs the identity path; the
-- inbox also lists newest-first per owner.
create index if not exists idx_in_app_notifications_owner_created
  on public.in_app_notifications (owner_id, created_at desc);

-- 3. Policies --------------------------------------------------------------
-- Read: the authenticated user, matched by owner id. The legacy email match is
-- retained for rows written by the subscription worker with an owner_id, but is
-- restricted to the caller's *verified* JWT email so a stolen or edited
-- user_metadata email cannot widen the result set.
drop policy if exists notifications_select_owner on public.in_app_notifications;
create policy notifications_select_owner on public.in_app_notifications
  for select to authenticated
  using (
    owner_id = (select auth.uid())
    or (
      owner_id is null
      and user_email = (select auth.jwt() ->> 'email')
    )
  );

-- Insert: an owner may write their own row. `owner_id is null` is no longer
-- accepted; server-side senders use the service role, which bypasses RLS.
drop policy if exists notifications_insert_owner on public.in_app_notifications;
create policy notifications_insert_owner on public.in_app_notifications
  for insert to authenticated
  with check (owner_id = (select auth.uid()));

-- Update: an owner may act on their own row; column privileges below limit that
-- to flipping is_read, so a client cannot rewrite the message it was sent.
drop policy if exists notifications_update_owner on public.in_app_notifications;
create policy notifications_update_owner on public.in_app_notifications
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- Delete: owner only, and only by id (never the email fallback).
drop policy if exists notifications_delete_owner on public.in_app_notifications;
create policy notifications_delete_owner on public.in_app_notifications
  for delete to authenticated
  using (owner_id = (select auth.uid()));

-- 4. Least-privilege grants ------------------------------------------------
-- Read the inbox, insert your own row, and mark it read — nothing else. The
-- column-scoped UPDATE grant is what forces the update policy above to be a
-- read-flag toggle rather than a rewrite primitive.
revoke all on public.in_app_notifications from public, anon, authenticated;
revoke insert, update, delete, truncate, references, trigger
  on public.in_app_notifications from authenticated;
grant select on public.in_app_notifications to authenticated;
grant insert (owner_id, user_email, title, message, is_read, created_at)
  on public.in_app_notifications to authenticated;
grant update (is_read) on public.in_app_notifications to authenticated;
grant all on public.in_app_notifications to service_role;

commit;


-- #####################################################################
-- STEP 2 of 4  -  The preference table the switch writes to.
-- source: supabase/migrations/20261204150100_notification_preferences_table.sql
-- #####################################################################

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


-- #####################################################################
-- STEP 3 of 4  -  Backfill existing owners + a service-role resolver.
-- source: supabase/migrations/20261204150200_notification_preferences_backfill.sql
-- #####################################################################

-- Make public.notification_preferences authoritative, without losing a single
-- stored choice.
--
-- 20261204080100 added the table. This migration:
--   1. backfills every owner who already flipped the switch, from the metadata
--      value the client wrote (`auth.users.raw_user_meta_data`), and
--   2. points the Edge consumers at the table, keeping the metadata read as a
--      legacy fallback.
--
-- The browser starts writing the table in the same release (src/lib/
-- notificationPreferences.ts writes the table first and keeps mirroring
-- metadata). While both layers are written, the table wins and is never
-- contradicted — the client writes them together from one value.
--
-- Idempotent: the backfill only inserts rows that do not exist yet, so re-running
-- it can never overwrite a choice made through the new table.
begin;

-- 1. Backfill --------------------------------------------------------------
-- Metadata values arrived as real booleans (current client) or the browser's
-- 'on'/'off' strings (older builds), so normalise both. Unrecognised or missing
-- values are left alone and fall through to the table's `true` default on first
-- insert — matching the server rule that only an explicit opt-out suppresses.
with parsed as (
  select
    u.id as owner_id,
    case lower(trim(u.raw_user_meta_data ->> 'booking_notifications_enabled'))
      when 'false' then false
      when 'off'   then false
      when '0'     then false
      when 'no'    then false
      when 'disabled' then false
      when 'true'  then true
      when 'on'    then true
      when '1'     then true
      when 'yes'   then true
      when 'enabled' then true
      else null
    end as enabled
  from auth.users u
  where u.raw_user_meta_data ? 'booking_notifications_enabled'
    and jsonb_typeof(u.raw_user_meta_data -> 'booking_notifications_enabled') in ('boolean', 'string')
)
insert into public.notification_preferences
  (owner_id, booking_enabled, reminder_enabled, payment_enabled)
select owner_id, enabled, enabled, enabled
  from parsed
 where enabled is not null
on conflict (owner_id) do nothing;

-- 2. Server-side resolution ------------------------------------------------
-- The Edge senders ask one question: may this owner be alerted right now?
-- Answer it from the table, falling back to the legacy metadata read so an
-- owner whose account predates this migration is never silently muted.
--
-- Returns NULL when the account has no explicit choice at all, which the
-- existing TypeScript helper already treats as "enabled" (only an explicit
-- false suppresses). SECURITY DEFINER because the callers run as service_role
-- and must read the row regardless of the owner's own RLS session.
create or replace function public.owner_notification_preference(p_owner_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  row_pref public.notification_preferences;
  legacy   text;
  legacy_b boolean;
begin
  if p_owner_id is null then
    return null;
  end if;

  select * into row_pref
    from public.notification_preferences
   where owner_id = p_owner_id;

  if found then
    return jsonb_build_object(
      'booking',  row_pref.booking_enabled,
      'reminder', row_pref.reminder_enabled,
      'payment',  row_pref.payment_enabled,
      'source',   'table'
    );
  end if;

  -- Legacy fallback: the JSONB metadata the pre-table client wrote.
  select u.raw_user_meta_data ->> 'booking_notifications_enabled'
    into legacy
    from auth.users u
   where u.id = p_owner_id;

  legacy_b := case lower(trim(coalesce(legacy, '')))
    when 'false' then false
    when 'off'   then false
    when '0'     then false
    when 'no'    then false
    when 'disabled' then false
    when 'true'  then true
    when 'on'    then true
    when '1'     then true
    when 'yes'   then true
    when 'enabled' then true
    else null
  end;

  if legacy_b is null then
    return null;
  end if;

  return jsonb_build_object(
    'booking',  legacy_b,
    'reminder', legacy_b,
    'payment',  legacy_b,
    'source',   'metadata'
  );
end
$$;

revoke all on function public.owner_notification_preference(uuid)
  from public, anon, authenticated;
grant execute on function public.owner_notification_preference(uuid)
  to service_role;

commit;


-- #####################################################################
-- STEP 4 of 4  -  Make the live push pipeline honour the switch.
-- source: supabase/migrations/20261204150300_push_pipeline_preference_gate.sql
-- #####################################################################

-- Make the notification switch actually silence the live push pipeline.
--
-- Production already runs a push pipeline that the repository never recorded:
-- schema `nexora_push_private` with `links`, `outbox` and `tickets`, an
-- `enqueue()` trigger on `public.studioflow_bookings`, a `bridge()` dispatcher,
-- and a per-minute cron job `nexora-beauty-business-push` calling `kick()`.
--
-- That pipeline never consults the owner's preference. `enqueue()` writes a
-- `booking_created` outbox row for every insert addressed to `owner_id`, and
-- `event_current()` only checks whether the booking is still live. So before
-- this migration the switch saved a preference that nothing read: turning
-- alerts OFF did not stop a single push.
--
-- This migration closes that loop for OWNER-directed events only. Customer
-- events (`booking_confirmed`, rewards, commissions) are a different consent and
-- are deliberately left alone — silencing an owner must not stop the customer
-- from being told their booking was confirmed.
--
-- Both function bodies below are the live definitions with the gate spliced in;
-- nothing else about them is altered.
--
-- Depends on 20261204080100 (the preference table). Idempotent: it replaces the
-- trigger function body and re-creates the trigger, both safe to re-run.
begin;

-- 1. The gate -------------------------------------------------------------
-- One place decides whether an owner-directed event may be delivered. Kept as
-- its own function so `enqueue()` stays readable and so the rule can be tested
-- without touching the trigger.
--
-- Fail-open: a missing row or a null owner means "deliver". Only an explicit
-- `false` suppresses, matching the guard in
-- supabase/functions/_shared/bookingNotificationPreference.ts.
create or replace function nexora_push_private.owner_alerts_enabled(p_owner uuid, p_kind text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  row_pref public.notification_preferences;
begin
  if p_owner is null then
    return true;
  end if;

  select * into row_pref
    from public.notification_preferences
   where owner_id = p_owner;

  if not found then
    return true;
  end if;

  -- Owner-directed event kinds, and the flag that governs each one. Kinds not
  -- listed here are not the owner's to silence, so they always pass.
  return case p_kind
    when 'booking_created' then row_pref.booking_enabled
    else true
  end;
end
$fn$;

revoke all on function nexora_push_private.owner_alerts_enabled(uuid, text)
  from public, anon, authenticated;
grant execute on function nexora_push_private.owner_alerts_enabled(uuid, text)
  to service_role;

-- 2. Enqueue, with the gate in front of the owner's booking alert ----------
-- Identical to the live body except that the `booking_created` insert is
-- skipped when that owner has switched booking alerts off. Event keys, conflict
-- targets, the customer confirmation, the reward and the commission events are
-- byte-for-byte unchanged.
create or replace function nexora_push_private.enqueue()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
begin
 if tg_table_name='studioflow_bookings' then
  if tg_op='INSERT' then
   if nexora_push_private.owner_alerts_enabled(new.owner_id,'booking_created') then
    insert into nexora_push_private.outbox(event_key,kind,source_id,recipient_id,status_label) values('booking_created:'||new.id,'booking_created',new.id,new.owner_id,new.status) on conflict do nothing;
   end if;
  end if;
  if new.status='confirmed' and (tg_op='INSERT' or old.status is distinct from new.status) then insert into nexora_push_private.outbox(event_key,kind,source_id,recipient_id,status_label) values('booking_confirmed:'||new.id,'booking_confirmed',new.id,new.customer_id,'confirmed') on conflict do nothing;end if;
 elsif tg_table_name='growth_partner_reward_claims' then
  if (tg_op='INSERT' and new.status<>'not_eligible') or (tg_op='UPDATE' and old.status is distinct from new.status) then insert into nexora_push_private.outbox(event_key,kind,source_id,recipient_id,status_label) values('reward:'||new.id||':'||new.status||':'||gen_random_uuid(),'reward_updated',new.id,new.partner_user_id,new.status) on conflict do nothing;end if;
 elsif tg_table_name='growth_partner_commissions' then
  if tg_op='INSERT' or old.status is distinct from new.status then insert into nexora_push_private.outbox(event_key,kind,source_id,recipient_id,status_label) values('commission:'||new.id||':'||new.status||':'||gen_random_uuid(),'commission_updated',new.id,new.partner_user_id,new.status) on conflict do nothing;end if;
 end if;
 return new;
end;
$fn$;

-- The live trigger keeps its name, timing and event list; recreating it here
-- makes this migration the recorded source of the wiring.
drop trigger if exists nexora_push_booking on public.studioflow_bookings;
create trigger nexora_push_booking
  after insert or update of status on public.studioflow_bookings
  for each row execute function nexora_push_private.enqueue();

-- 3. Stop queued alerts the owner has since switched off ------------------
-- A row can already be sitting in the outbox when the switch is flipped. The
-- dispatcher re-checks `event_current()` before sending, so extending that
-- function is what actually cancels an in-flight owner alert. Every other branch
-- is the live logic unchanged.
create or replace function nexora_push_private.event_current(e nexora_push_private.outbox)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
 case e.kind
 when 'booking_created' then return nexora_push_private.owner_alerts_enabled(e.recipient_id,'booking_created') and exists(select 1 from public.studioflow_bookings b where b.id=e.source_id and b.owner_id=e.recipient_id and b.status not in ('cancelled'));
 when 'booking_confirmed' then return exists(select 1 from public.studioflow_bookings b where b.id=e.source_id and b.customer_id=e.recipient_id and b.status='confirmed');
 when 'legacy_booking_created' then return exists(select 1 from public.bookings b where b.id=e.source_id and nexora_push_private.legacy_booking_state(to_jsonb(b)) not in ('cancelled','expired','no_show') and (b.owner_id=e.recipient_id or b.owner_id is null and exists(select 1 from public.salons s join public.organization_members m on m.organization_id=s.organization_id where s.id=b.salon_id and m.user_id=e.recipient_id and m.role='owner' and m.status='active')));
 when 'legacy_booking_confirmed' then return exists(select 1 from public.bookings b where b.id=e.source_id and b.user_id=e.recipient_id and nexora_push_private.legacy_booking_state(to_jsonb(b))='confirmed');
 when 'reward_updated' then return exists(select 1 from public.growth_partner_reward_claims r where r.id=e.source_id and r.partner_user_id=e.recipient_id and r.status=e.status_label);
 when 'commission_updated' then return exists(select 1 from public.growth_partner_commissions c where c.id=e.source_id and c.partner_user_id=e.recipient_id and c.status=e.status_label);
 else return false;
 end case;
end;
$fn$;

commit;


