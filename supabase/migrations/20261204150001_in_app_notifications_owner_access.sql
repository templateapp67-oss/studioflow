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
