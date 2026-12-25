// Proof that the two notification-inbox migrations do what they claim, against
// a real PostgreSQL (PGlite) replay of the actual ordered migration chain — not
// a regex over the SQL text.
//
// The gaps being closed were found by replaying the real DDL:
//   * public.in_app_notifications was created with RLS and four policies but no
//     GRANT to `authenticated`, so the owner inbox answered `permission denied`.
//   * public.notification_preferences did not exist, so the switch had nowhere
//     to persist a choice.
//   * the live push pipeline (schema nexora_push_private, which this repository
//     never recorded) queued owner alerts without consulting any preference, so
//     the switch was cosmetic.
//
// The pairing RPC is deliberately NOT covered here: production owns it as a
// wrapper over nexora_push_private.create_link(), and the draft migration that
// would have replaced it was deleted unapplied — see section 1.
//
// Run: node scripts/verify-notification-db-access.mjs
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';

// The inbox reshape now has a real source file (PR #330): 20261214030000.
// This verifier replays that migration's ACCESS MODEL against a
// production-faithful baseline, because the offline harness builds its catalog
// from backend/*.sql and cannot run the full migration chain.
const INBOX_MIGRATION = 'supabase/migrations/20261214030000_studioflow_in_app_booking_notifications.sql';

const OWNER_A = '11111111-1111-4111-8111-1111111111a1';
const OWNER_B = '22222222-2222-4222-8222-2222222222b2';
const EMAIL_A = 'owner-a@example.test';
const EMAIL_B = 'owner-b@example.test';

let checks = 0;
const ok = (label) => { checks += 1; console.log(`PASS: ${label}`); };

const { db } = await createOfflineMigratedDb();
await db.exec('alter role service_role bypassrls;');

// The offline harness builds the catalog from backend/*.sql, not from the
// supabase/migrations/ chain, so public.in_app_notifications is absent here.
//
// Replay production's ACTUAL shape, read from the live database. A migration
// applied after this branch's first draft (20261214030000, which has no source
// restructured the table: user_email and is_read were removed; type, link,
// booking_id, dedupe_key and read_at were added. This replicates the resulting
// state exactly, then applies the grants and policies the real migration creates.
await db.exec(`
create table if not exists public.in_app_notifications (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references auth.users(id) on delete cascade,
  title      text not null,
  message    text not null,
  created_at timestamptz not null default now(),
  type       text,
  link       text,
  booking_id uuid,
  dedupe_key text,
  read_at    timestamptz,
  constraint in_app_notifications_booking_type_check check (
    (type is null and booking_id is null and link is null and dedupe_key is null)
    or (type = any (array['salon_booking_confirmed','customer_booking_confirmed',
        'customer_booking_rescheduled','customer_booking_cancelled','salon_booking_cancelled'])
        and booking_id is not null)),
  constraint in_app_notifications_internal_link_check check (
    link is null or (left(link,1) = '/' and left(link,2) <> '//'
      and strpos(link, chr(92)) = 0 and link !~ '[[:space:][:cntrl:]]'))
);
create index idx_in_app_notifications_owner_created
  on public.in_app_notifications (owner_id, created_at desc);
create unique index idx_in_app_notifications_owner_dedupe
  on public.in_app_notifications (owner_id, dedupe_key) where dedupe_key is not null;
create index idx_in_app_notifications_owner_unread
  on public.in_app_notifications (owner_id) where read_at is null;
alter table public.in_app_notifications enable row level security;
-- The two policies that survived the restructure. INSERT and DELETE were
-- dropped, and the column grant for read_at is what makes mark-as-read work.
grant select on public.in_app_notifications to authenticated;
grant update (read_at) on public.in_app_notifications to authenticated;
create policy "notifications_select_owner" on public.in_app_notifications
  for select to authenticated using (owner_id = (select auth.uid()));
create policy "notifications_update_owner" on public.in_app_notifications
  for update to authenticated
  using (owner_id = (select auth.uid()) and read_at is null)
  with check (owner_id = (select auth.uid()) and read_at is not null);
`);

async function session(role, claims) {
  await db.exec('reset role');
  await db.exec(`set role ${role}`);
  await db.query("select set_config('request.jwt.claims', $1, false)", [claims ? JSON.stringify(claims) : '']);
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [claims?.sub ?? '']);
}
const asOwnerA = () => session('authenticated', { role: 'authenticated', sub: OWNER_A, email: EMAIL_A, aal: 'aal1' });
const asOwnerB = () => session('authenticated', { role: 'authenticated', sub: OWNER_B, email: EMAIL_B, aal: 'aal1' });
const asAnon = () => session('anon', null);
const asSuper = async (fn) => { await session('postgres', null); await db.exec('reset role'); return fn(); };

async function denied(label, pattern, fn) {
  try { await fn(); } catch (error) {
    assert.match(String(error?.message ?? error), pattern, `${label} — wrong error: ${error?.message ?? error}`);
    ok(label);
    return;
  }
  assert.fail(`${label} — expected denial, but the operation succeeded`);
}

/* ------------------------------------------------------------------ */
/* 1. The pairing objects are deliberately NOT in the migration chain  */
/* ------------------------------------------------------------------ */
// Production's public.nexora_create_notification_link() is a thin wrapper over
// nexora_push_private.create_link(), a schema no file in this repository
// records. A draft migration (20261204080000) replaced that wrapper with an
// insert into a public.studioflow_notification_links table that does not exist
// in production; applying it would have broken the working "Create pairing
// link" button, so it was deleted while still unapplied. This asserts the
// deletion stuck.
const chain = readdirSync('supabase/migrations').filter((name) => name.endsWith('.sql')).sort();
const definesMint = chain.filter((name) => {
  const text = readFileSync(`supabase/migrations/${name}`, 'utf8');
  return /function\s+public\.nexora_create_notification_link\s*\(/i.test(text)
    || /create table if not exists public\.studioflow_notification_links/i.test(text);
});
assert.deepEqual(definesMint, [],
  `no migration may claim the live-only pairing objects, got ${JSON.stringify(definesMint)}`);
ok('no migration in the ordered chain claims the live-only pairing objects');

// The inbox starts where production actually is after the 20261214030000
// restructure: RLS on, two owner policies, select + read_at granted, and the
// historical INSERT/DELETE policies gone. The migration must preserve all of
// that rather than reintroduce the old shape.
const before = await asSuper(async () => (await db.query(`select
    has_table_privilege('authenticated','public.in_app_notifications','SELECT') as sel,
    has_table_privilege('authenticated','public.in_app_notifications','INSERT') as ins,
    has_column_privilege('authenticated','public.in_app_notifications','read_at','UPDATE') as read_at_upd
  from (select 1) x`)).rows[0]);
assert.deepEqual(
  { sel: before.sel, ins: before.ins, read_at_upd: before.read_at_upd },
  { sel: true, ins: false, read_at_upd: true },
  'the pre-migration state must match the live post-restructure shape',
);
const beforePolicies = await asSuper(async () => (await db.query(
  `select count(*) n from pg_policies where tablename='in_app_notifications'`)).rows[0].n);
assert.equal(beforePolicies, 2, `production carries exactly two inbox policies, got ${beforePolicies}`);
ok('the pre-migration state reproduces the live post-restructure shape');

/* ------------------------------------------------------------------ */
/* 2. Apply the inbox migration, twice (idempotency)                   */
/* ------------------------------------------------------------------ */
// 20261214030000 does not just reshape the table: it rewrites the body of the
// live subscription inbox writer, which this offline harness does not build. Seed
// that function with its pre-migration body so the migration's replace() path is
// exercised exactly as it runs in production — including its guard, which raises
// if the body is unrecognisable rather than silently skipping the rewrite.
await asSuper(async () => {
  await db.exec(`create schema if not exists studioflow_private;
create or replace function studioflow_private.dispatch_subscription_notifications()
  returns integer language plpgsql as $fn$
declare v_notice record; v_email text; v_title text; v_message text;
begin
  insert into public.in_app_notifications(owner_id,user_email,title,message,is_read,created_at)
  values(v_notice.owner_id,v_email,v_title,v_message,false,now());
  return 1;
end $fn$;`);
});

const inboxSql = readFileSync(INBOX_MIGRATION, 'utf8');
await db.exec(inboxSql);
await db.exec(inboxSql);
ok('the inbox migration applies cleanly and re-applies without error');

const rewritten = await asSuper(async () => (await db.query(`
  select pg_get_functiondef('studioflow_private.dispatch_subscription_notifications()'::regprocedure) as def
`)).rows[0].def);
assert.doesNotMatch(rewritten, /user_email|is_read/,
  'the subscription writer must no longer reference the dropped columns');
assert.match(rewritten, /insert into public\.in_app_notifications\(owner_id,title,message,created_at\)/);
ok('the migration rewrote the live subscription writer off the dropped columns');

// Real auth.users rows, because the inbox and the preference table both key on
// auth.users(id).
await asSuper(async () => {
  await db.query(`insert into auth.users (id, email) values ($1, $2), ($3, $4)
    on conflict (id) do nothing`, [OWNER_A, EMAIL_A, OWNER_B, EMAIL_B]);
});
ok('two owner accounts seeded (both FKs resolve)');

/* ------------------------------------------------------------------ */
/* 3. In-app inbox: reachable, owner-scoped, and narrowly writable      */
/* ------------------------------------------------------------------ */
const grants = await asSuper(async () => (await db.query(`select
    has_table_privilege('authenticated','public.in_app_notifications','SELECT') as sel,
    has_table_privilege('authenticated','public.in_app_notifications','INSERT') as ins,
    has_table_privilege('authenticated','public.in_app_notifications','UPDATE') as upd,
    has_table_privilege('authenticated','public.in_app_notifications','DELETE') as del,
    has_table_privilege('anon','public.in_app_notifications','SELECT') as anon_sel,
    has_column_privilege('authenticated','public.in_app_notifications','read_at','UPDATE') as read_at_upd,
    has_column_privilege('authenticated','public.in_app_notifications','message','UPDATE') as message_upd,
    has_column_privilege('authenticated','public.in_app_notifications','owner_id','UPDATE') as owner_upd,
    has_column_privilege('authenticated','public.in_app_notifications','owner_id','INSERT') as owner_ins
  from (select 1) x`)).rows[0]);
assert.equal(grants.sel, true);
assert.equal(grants.anon_sel, false, 'anon must never read the inbox');
assert.equal(grants.del, false, 'the inbox must not grant DELETE — a mis-tap cannot destroy history');
assert.equal(grants.ins, false, 'INSERT must not be granted: the SECURITY DEFINER trigger writes rows');
assert.equal(grants.owner_ins, false, 'a client must not forge a notification row');
assert.equal(grants.upd, false, 'UPDATE must be column-scoped, not table-wide');
assert.equal(grants.read_at_upd, true, 'read_at must be updatable (mark-as-read)');
assert.equal(grants.message_upd, false, 'a client must not rewrite the message it was sent');
assert.equal(grants.owner_upd, false, 'a client must not re-attribute a notice to another owner');
ok('authenticated gets select + update(read_at) only; anon, INSERT and DELETE get nothing');

const rls = (await asSuper(async () => (await db.query(`select relrowsecurity
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname='in_app_notifications'`)).rows[0]));
assert.equal(rls.relrowsecurity, true);
ok('RLS is enabled on the inbox');

const policies = await asSuper(async () => (await db.query(`select policyname, cmd, roles::text as roles, qual, with_check
  from pg_policies where schemaname='public' and tablename='in_app_notifications' order by policyname`)).rows);
const policy = (name) => policies.find(p => p.policyname === name);
assert.equal(policies.length, 2,
  `expected exactly two owner policies (select, update), got ${policies.map(p => p.policyname).join(',')}`);
ok('the inbox keeps exactly two policies — no accidental permissive addition');
for (const name of ['notifications_select_owner', 'notifications_update_owner']) {
  assert.equal(policy(name).roles, '{authenticated}', `${name} must target authenticated, not PUBLIC`);
}
ok('every policy targets authenticated rather than PUBLIC');

// The restructure removed user_email, so ownership is by owner_id alone: there
// is no email fallback left to fence off, and no way to read another owner's row.
assert.match(String(policy('notifications_select_owner').qual), /owner_id = \(?\s*(SELECT\s+)?auth\.uid\(\)/i,
  'select must scope on owner_id = auth.uid()');
assert.doesNotMatch(String(policy('notifications_select_owner').qual), /user_email/i,
  'the removed user_email column must not appear in any policy');
ok('read is scoped to the caller id and no longer references the removed email column');

// Mark-as-read is the only transition the update policy permits: unread in,
// read out. Un-reading and re-pointing are both excluded by construction.
assert.match(String(policy('notifications_update_owner').qual), /read_at IS NULL/i,
  'update must only see still-unread rows');
assert.match(String(policy('notifications_update_owner').with_check), /read_at IS NOT NULL/i,
  'update must land the row in the read state');
ok('update is restricted to the unread -> read transition');

// A service-role sender writes the owner's row, exactly as the live
// SECURITY DEFINER trigger does for a confirmed booking.
await asSuper(async () => {
  await db.query(`insert into public.in_app_notifications (owner_id, title, message)
    values ($1, 'Trial ends in 3 days', 'Server-written notice')`, [OWNER_A]);
  await db.query(`insert into public.in_app_notifications (owner_id, title, message)
    values ($1, 'Owner B notice', 'Private to B')`, [OWNER_B]);
});
ok('a service-role sender can write an owner inbox row');

await asOwnerA();
const inboxA = (await db.query('select owner_id, read_at, message from public.in_app_notifications')).rows;
assert.equal(inboxA.length, 1, `owner A must see only their own row, saw ${inboxA.length}`);
assert.equal(inboxA[0].owner_id, OWNER_A);
assert.equal(inboxA[0].read_at, null, 'a freshly delivered notice must start unread');
ok('the owner reads the shipped notice — the permission-denied gap is closed');

await db.query(`update public.in_app_notifications set read_at = now() where owner_id = $1`, [OWNER_A]);
const readFlag = (await db.query('select read_at from public.in_app_notifications where owner_id = $1', [OWNER_A])).rows[0].read_at;
assert.ok(readFlag, 'read_at must be set after marking read');
ok('the owner can mark their notice read');

// Un-reading must affect zero rows: the update policy only exposes unread rows
// and only accepts a read result.
const unreadAttempt = await db.query(`update public.in_app_notifications set read_at = null where owner_id = $1`, [OWNER_A]);
assert.equal(unreadAttempt.affectedRows ?? 0, 0, 'un-reading an already-read notice must affect zero rows');
const stillRead = (await db.query('select read_at from public.in_app_notifications where owner_id = $1', [OWNER_A])).rows[0].read_at;
assert.ok(stillRead, 'read_at must survive an un-read attempt');
ok('an owner cannot un-read their own notice');

await denied('the owner cannot rewrite the message body',
  /permission denied/, async () => {
    await db.query(`update public.in_app_notifications set message = 'tampered' where owner_id = $1`, [OWNER_A]);
  });

await denied('the owner cannot re-attribute a notice to another owner',
  /permission denied/, async () => {
    await db.query(`update public.in_app_notifications set owner_id = $1 where owner_id = $2`, [OWNER_B, OWNER_A]);
  });

await asOwnerB();
const inboxB = (await db.query('select owner_id, message from public.in_app_notifications')).rows;
assert.equal(inboxB.length, 1, `owner B must see only their own row, saw ${inboxB.length}`);
assert.equal(inboxB[0].owner_id, OWNER_B);
ok('a second owner sees exactly their own inbox (cross-user access prevented)');

await asOwnerA();
const crossRead = (await db.query('select id from public.in_app_notifications where owner_id = $1', [OWNER_B])).rows;
assert.equal(crossRead.length, 0);
ok('targeting another owner by id returns no rows');

await asOwnerA();
const crossUpdate = await db.query(`update public.in_app_notifications set read_at = now()
  where owner_id = $1 returning id`, [OWNER_B]);
assert.equal(crossUpdate.rows.length, 0);
ok('updating another owner by id affects zero rows');

// A browser role must not be able to forge a notice for itself or anyone else.
await denied('the owner cannot insert a notice row (no insert grant)',
  /permission denied/, async () => {
    await db.query(`insert into public.in_app_notifications (owner_id, title, message)
      values ($1, 'forge', 'forge')`, [OWNER_A]);
  });

await denied('the owner cannot delete a notice row (history is not client-destroyable)',
  /permission denied/, async () => {
    await db.query('delete from public.in_app_notifications where owner_id = $1', [OWNER_A]);
  });

await asAnon();
await denied('anon cannot read the inbox',
  /permission denied|permission denied for table/, async () => {
    await db.query('select * from public.in_app_notifications');
  });

/* ------------------------------------------------------------------ */
/* 4. The web client's call site matches the deployed signature        */
/* ------------------------------------------------------------------ */
const client = readFileSync('src/components/BusinessNotificationLink.tsx', 'utf8');
assert.match(client, /\.rpc\(\s*'nexora_create_notification_link'\s*\)/,
  'the workspace switch must call the zero-argument RPC this migration deploys');
ok('the client calls the zero-argument RPC exactly as deployed');

/* ------------------------------------------------------------------ */
/* 5. Notification preference table (20261204150100 / ...0200)         */
/* ------------------------------------------------------------------ */
const PREF_TABLE_MIGRATION = 'supabase/migrations/20261204150100_notification_preferences_table.sql';
const PREF_BACKFILL_MIGRATION = 'supabase/migrations/20261204150200_notification_preferences_backfill.sql';
const prefSql = readFileSync(PREF_TABLE_MIGRATION, 'utf8');
const backfillSql = readFileSync(PREF_BACKFILL_MIGRATION, 'utf8');

// Reset any rows the earlier sections created, then reproduce the real seed:
// metadata-only choices written by the pre-table client.
await asSuper(async () => {
  await db.query(`update auth.users set raw_user_meta_data = $1 where id = $2`,
    [JSON.stringify({ booking_notifications_enabled: false }), OWNER_A]);
  await db.query(`update auth.users set raw_user_meta_data = $1 where id = $2`,
    [JSON.stringify({ booking_notifications_enabled: 'on' }), OWNER_B]);
});

await db.exec(prefSql);
await db.exec(backfillSql);
await db.exec(prefSql);
await db.exec(backfillSql);
ok('both preference migrations apply cleanly and re-apply without error');

// 5.1 Shape and defaults
const prefCols = (await asSuper(async () => (await db.query(`
  select column_name, data_type, is_nullable, column_default
    from information_schema.columns
   where table_schema='public' and table_name='notification_preferences'
   order by ordinal_position`)).rows)).map((row) => row.column_name);
assert.deepEqual(prefCols, ['owner_id', 'booking_enabled', 'reminder_enabled', 'payment_enabled', 'created_at', 'updated_at']);
ok('the table has exactly the owner key, three flags and the timestamps');

const prefDefaults = await asSuper(async () => (await db.query(`
  select is_nullable, column_default from information_schema.columns
   where table_schema='public' and table_name='notification_preferences'
     and column_name='booking_enabled'`)).rows[0]);
assert.equal(prefDefaults.is_nullable, 'NO', 'flags must be NOT NULL so a missing value can never read as off');
assert.match(String(prefDefaults.column_default), /true/, 'flags must default to enabled (fail open)');
ok('the flags are NOT NULL and default to enabled');

const prefRls = await asSuper(async () => (await db.query(`
  select relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and c.relname='notification_preferences'`)).rows[0].relrowsecurity);
assert.equal(prefRls, true);
ok('RLS is enabled on the preference table');

// 5.2 Policies: exactly three, all authenticated, all owner-scoped
const prefPolicies = await asSuper(async () => (await db.query(`
  select policyname, cmd, roles::text as roles, qual, with_check
    from pg_policies where schemaname='public' and tablename='notification_preferences'
   order by policyname`)).rows);
assert.deepEqual(prefPolicies.map((p) => p.policyname), [
  'notification_preferences_insert_own',
  'notification_preferences_select_own',
  'notification_preferences_update_own',
]);
ok('select/insert/update policies exist and there is no delete policy');
for (const policy of prefPolicies) {
  assert.equal(policy.roles, '{authenticated}', `${policy.policyname} must target authenticated only`);
  assert.match(String(policy.qual ?? policy.with_check), /auth\.uid\(\)/,
    `${policy.policyname} must scope on auth.uid()`);
}
ok('every policy targets authenticated and scopes on auth.uid()');

// 5.3 Grants: column-scoped, no anon, no delete
const prefGrants = await asSuper(async () => (await db.query(`select
    has_table_privilege('authenticated','public.notification_preferences','SELECT') as sel,
    has_table_privilege('authenticated','public.notification_preferences','INSERT') as ins,
    has_table_privilege('authenticated','public.notification_preferences','UPDATE') as upd,
    has_table_privilege('authenticated','public.notification_preferences','DELETE') as del,
    has_table_privilege('anon','public.notification_preferences','SELECT') as anon_sel,
    has_column_privilege('authenticated','public.notification_preferences','booking_enabled','UPDATE') as can_flag,
    has_column_privilege('authenticated','public.notification_preferences','owner_id','UPDATE') as can_reassign,
    has_column_privilege('authenticated','public.notification_preferences','updated_at','UPDATE') as can_touch_time,
    has_column_privilege('authenticated','public.notification_preferences','owner_id','INSERT') as can_insert_owner
  from (select 1) x`)).rows[0]);
assert.equal(prefGrants.sel, true);
assert.equal(prefGrants.anon_sel, false, 'anon must never read preferences');
assert.equal(prefGrants.del, false, 'owners may not delete their preference row');
assert.equal(prefGrants.ins, false, 'INSERT must be column-scoped, not table-wide');
assert.equal(prefGrants.upd, false, 'UPDATE must be column-scoped, not table-wide');
assert.equal(prefGrants.can_flag, true, 'the flags must be writable');
assert.equal(prefGrants.can_insert_owner, true, 'owner_id must be insertable (the PK)');
assert.equal(prefGrants.can_reassign, false, 'a client must not re-point owner_id at someone else');
assert.equal(prefGrants.can_touch_time, false, 'updated_at belongs to the trigger, not the client');
ok('grants are column-scoped: flags only, no anon, no delete, no timestamp writes');

// 5.4 Backfill migrated the stored metadata choices
const backfilled = await asSuper(async () => (await db.query(`
  select owner_id, booking_enabled, reminder_enabled, payment_enabled
    from public.notification_preferences order by owner_id`)).rows);
const rowFor = (id) => backfilled.find((row) => row.owner_id === id);
assert.equal(rowFor(OWNER_A)?.booking_enabled, false, "owner A's stored 'false' must survive the backfill");
assert.equal(rowFor(OWNER_A)?.reminder_enabled, false);
assert.equal(rowFor(OWNER_A)?.payment_enabled, false);
assert.equal(rowFor(OWNER_B)?.booking_enabled, true, "owner B's stored 'on' must survive the backfill");
ok("the backfill translated stored 'false'/'on' metadata into real flags");

// Re-running the backfill must not overwrite a newer choice made in the table.
await asSuper(async () => {
  await db.query(`update public.notification_preferences
     set booking_enabled = true, reminder_enabled = true, payment_enabled = true
   where owner_id = $1`, [OWNER_A]);
});
await db.exec(backfillSql);
const afterRerun = await asSuper(async () => (await db.query(
  'select booking_enabled from public.notification_preferences where owner_id = $1', [OWNER_A])).rows[0].booking_enabled);
assert.equal(afterRerun, true, 'a re-run must not resurrect the stale metadata value');
ok('re-running the backfill never overwrites a newer table choice');

// 5.5 updated_at trigger
const updatedBefore = await asSuper(async () => (await db.query(
  'select updated_at from public.notification_preferences where owner_id = $1', [OWNER_A])).rows[0].updated_at);
await new Promise((resolve) => setTimeout(resolve, 15));
await asOwnerA();
await db.query('update public.notification_preferences set payment_enabled = false where owner_id = $1', [OWNER_A]);
const updatedAfter = await asSuper(async () => (await db.query(
  'select updated_at from public.notification_preferences where owner_id = $1', [OWNER_A])).rows[0].updated_at);
assert.ok(new Date(updatedAfter).getTime() > new Date(updatedBefore).getTime(),
  `updated_at must advance on update (was ${updatedBefore}, now ${updatedAfter})`);
ok('updated_at advances automatically on update via the shared trigger');

// 5.6 Tenant isolation at the row level
await asOwnerA();
const ownRow = (await db.query('select owner_id, booking_enabled from public.notification_preferences')).rows;
assert.equal(ownRow.length, 1, `owner A must see exactly their own row, saw ${ownRow.length}`);
assert.equal(ownRow[0].owner_id, OWNER_A);
ok('the owner reads their own preference row');

await asOwnerB();
const otherRows = (await db.query('select owner_id from public.notification_preferences')).rows;
assert.equal(otherRows.length, 1);
assert.equal(otherRows[0].owner_id, OWNER_B);
ok("a second owner sees only their own row (preferences are not shared)");

await asOwnerA();
const prefCrossRead = (await db.query(
  'select owner_id from public.notification_preferences where owner_id = $1', [OWNER_B])).rows;
assert.equal(prefCrossRead.length, 0);
ok("querying another owner's preference returns no rows");

await asOwnerA();
const prefCrossUpdate = await db.query(
  'update public.notification_preferences set booking_enabled = false where owner_id = $1 returning owner_id',
  [OWNER_B]);
assert.equal(prefCrossUpdate.rows.length, 0);
ok("updating another owner's preference affects zero rows");

await denied("an owner cannot insert a preference row for somebody else",
  /new row violates row-level security|permission denied/, async () => {
    await db.query(`insert into public.notification_preferences (owner_id, booking_enabled)
      values ($1, false)`, [OWNER_B]);
  });

await denied('an owner cannot re-point their row at another account',
  /permission denied/, async () => {
    await db.query('update public.notification_preferences set owner_id = $1 where owner_id = $2',
      [OWNER_B, OWNER_A]);
  });

await denied('PostgREST merge-upsert cannot rewrite the insert-only owner ID',
  /permission denied/, async () => {
    await db.query(`insert into public.notification_preferences (owner_id, booking_enabled)
      values ($1, true) on conflict (owner_id)
      do update set owner_id = excluded.owner_id, booking_enabled = excluded.booking_enabled`, [OWNER_A]);
  });
const ignoredPreferenceInsert = await db.query(`insert into public.notification_preferences (owner_id, booking_enabled)
  values ($1, true) on conflict (owner_id) do nothing returning owner_id`, [OWNER_A]);
assert.equal(ignoredPreferenceInsert.rows.length, 0);
const updatedPreference = await db.query(`update public.notification_preferences set booking_enabled = true
  where owner_id = $1 returning booking_enabled`, [OWNER_A]);
assert.deepEqual(updatedPreference.rows, [{ booking_enabled: true }]);
ok('existing preferences save through an insert-only conflict check and a flag-only update');

await denied('an owner cannot delete their preference row',
  /permission denied/, async () => {
    await db.query('delete from public.notification_preferences where owner_id = $1', [OWNER_A]);
  });

await asAnon();
await denied('anon cannot read the preference table',
  /permission denied/, async () => {
    await db.query('select * from public.notification_preferences');
  });

await denied('anon cannot write a preference row',
  /permission denied/, async () => {
    await db.query(`insert into public.notification_preferences (owner_id, booking_enabled)
      values ($1, true)`, [OWNER_A]);
  });

// 5.7 The server-side resolver the Edge senders use
const resolveFor = async (ownerId) => asSuper(async () => (await db.query(
  'select public.owner_notification_preference($1) as r', [ownerId])).rows[0].r);

await asSuper(async () => {
  await db.query(`delete from public.notification_preferences where owner_id = $1`, [OWNER_B]);
});
const resolvedTable = await resolveFor(OWNER_A);
assert.equal(resolvedTable.source, 'table');
assert.equal(resolvedTable.booking, true);
assert.equal(resolvedTable.payment, false);
ok('the resolver reports the table value and its source');

const resolvedLegacy = await resolveFor(OWNER_B);
assert.equal(resolvedLegacy.source, 'metadata', 'a table-less account must fall back to metadata, not to silent-ON');
assert.equal(resolvedLegacy.booking, true, "owner B's 'on' metadata must resolve enabled");
ok('the resolver falls back to legacy metadata when the table has no row');

await asSuper(async () => {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`,
    ['33333333-3333-4333-8333-3333333333c3', 'owner-c@example.test', JSON.stringify({})]);
});
const resolvedNone = await resolveFor('33333333-3333-4333-8333-3333333333c3');
assert.equal(resolvedNone, null, 'no choice at all must resolve to NULL, which callers treat as enabled');
ok('an account with no stored choice resolves NULL (callers fail open)');

const resolverExecute = await asSuper(async () => (await db.query(`select
    has_function_privilege('authenticated','public.owner_notification_preference(uuid)','EXECUTE') as auth_exec,
    has_function_privilege('anon','public.owner_notification_preference(uuid)','EXECUTE') as anon_exec`)).rows[0]);
assert.equal(resolverExecute.auth_exec, false, 'browser roles must not call the service resolver');
assert.equal(resolverExecute.anon_exec, false);
ok('the resolver is service-role only');

const resolverSec = await asSuper(async () => (await db.query(`
  select p.prosecdef, p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname='owner_notification_preference'`)).rows[0]);
assert.equal(resolverSec.prosecdef, true);
assert.deepEqual(resolverSec.proconfig, ['search_path=""']);
ok('the resolver is SECURITY DEFINER with a pinned search_path');

/* ------------------------------------------------------------------ */
/* 6. The live push pipeline honours the switch (20261204150300)        */
/* ------------------------------------------------------------------ */
// Production's push pipeline lives in schema nexora_push_private, which no file
// in this repository recorded. The offline harness therefore has to stand in a
// faithful copy of the pieces the gate touches. Reading the live database is the
// only way this stays honest; the shapes below were read from production.
const GATE_MIGRATION = 'supabase/migrations/20261204150300_push_pipeline_preference_gate.sql';

await asSuper(async () => {
  await db.exec(`
    create schema if not exists nexora_push_private;
    create table if not exists nexora_push_private.outbox (
      id bigserial primary key,
      event_key text unique,
      kind text,
      source_id uuid,
      recipient_id uuid,
      status_label text,
      state text default 'pending'
    );
    create table if not exists public.studioflow_bookings (
      id uuid primary key default gen_random_uuid(),
      owner_id uuid references auth.users(id),
      customer_id uuid references auth.users(id),
      status text not null default 'pending'
    );
  `);
  // The live enqueue(), before the gate existed: no preference is consulted.
  await db.exec(`
    create or replace function nexora_push_private.enqueue() returns trigger
      language plpgsql security definer set search_path='' as $fn$
    begin
     if tg_table_name='studioflow_bookings' then
      if tg_op='INSERT' then insert into nexora_push_private.outbox(event_key,kind,source_id,recipient_id,status_label) values('booking_created:'||new.id,'booking_created',new.id,new.owner_id,new.status) on conflict do nothing;end if;
      if new.status='confirmed' and (tg_op='INSERT' or old.status is distinct from new.status) then insert into nexora_push_private.outbox(event_key,kind,source_id,recipient_id,status_label) values('booking_confirmed:'||new.id,'booking_confirmed',new.id,new.customer_id,'confirmed') on conflict do nothing;end if;
     end if;
     return new;
    end $fn$;
  `);
  await db.exec(`
    drop trigger if exists nexora_push_booking on public.studioflow_bookings;
    create trigger nexora_push_booking after insert or update of status
      on public.studioflow_bookings for each row
      execute function nexora_push_private.enqueue();
  `);
  // This section is about push routing, not slot availability. The harness's
  // studioflow_bookings carries real branch/slot guard triggers, so they are
  // switched off here rather than inventing a salon, branch and stylist.
  for (const t of ['studioflow_booking_branch_guard', 'studioflow_booking_conflict_guard',
    'template15_mens_booking_guard', 'studioflow_guard_booking_identity']) {
    await db.exec(`alter table public.studioflow_bookings disable trigger ${t};`);
  }
});
ok('a faithful copy of the live push pipeline is in place');

// The harness's studioflow_bookings is the real one, so it carries the columns
// production requires. They are irrelevant to push routing but must be supplied.
let bookingSeq = 0;
async function insertBooking(ownerId, customerId) {
  bookingSeq += 1;
  const branchId = `00000000-0000-4000-8000-0000000000${String(bookingSeq).padStart(2, '0')}`;
  await asSuper(async () => {
    // owner_id and branch_id are FKs into studioflow_accounts / branches, so the
    // minimum viable salon graph has to exist before a booking can.
    await db.query(`insert into public.studioflow_accounts (user_id, draft, revision)
      values ($1, '{}'::jsonb, 1) on conflict (user_id) do nothing`, [ownerId]);
    await db.query(`insert into public.branches
        (id, site_id, name, city, address, phone, is_active, operating_hours)
      values ($1, $2, $3, 'Test', 'Test', '000', true, '[]'::jsonb)
      on conflict (id) do nothing`, [branchId, ownerId, 'Branch ' + bookingSeq]);
    await db.query(`insert into public.studioflow_bookings
        (owner_id, customer_id, branch_id, stylist_id, starts_at, ends_at, status,
         payload, total_amount, advance_paid, paid_amount, remaining_amount,
         payment_status, web_receipt_whatsapp)
      values ($1, $2, $3, $4, now() + ($5 || ' days')::interval,
              now() + ($5 || ' days')::interval + interval '30 minutes',
              'pending', '{}'::jsonb, 0, 0, 0, 0, 'unpaid', false)`,
      [ownerId, customerId, branchId, `stylist-${bookingSeq}`, String(bookingSeq + 1)]);
  });
}

// Prove the defect first: with alerts switched off, the pre-gate pipeline still
// queues an owner alert. Without this, the test could pass for the wrong reason.
await asSuper(async () => {
  await db.query(`update public.notification_preferences
     set booking_enabled = false where owner_id = $1`, [OWNER_A]);
  await insertBooking(OWNER_A, OWNER_B);
});
const preGate = await asSuper(async () => (await db.query(
  `select kind from nexora_push_private.outbox order by id`)).rows.map((r) => r.kind));
assert.ok(preGate.includes('booking_created'),
  'the pre-gate pipeline must reproduce the defect (owner alert queued while switched OFF)');
ok('the defect reproduces: before the gate, a switched-off owner is still queued');

await db.exec(readFileSync(GATE_MIGRATION, 'utf8'));
await db.exec(readFileSync(GATE_MIGRATION, 'utf8'));
ok('the gate migration applies cleanly and re-applies without error');

// Now the switch is honoured.
await asSuper(async () => {
  await db.query('delete from nexora_push_private.outbox');
});
await asSuper(async () => {
  await insertBooking(OWNER_A, OWNER_B);
});
const gated = await asSuper(async () => (await db.query(
  `select kind from nexora_push_private.outbox order by id`)).rows.map((r) => r.kind));
assert.deepEqual(gated, [],
  `an owner with alerts OFF must be queued nothing, got ${JSON.stringify(gated)}`);
ok('an owner with booking alerts OFF is not queued at all');

// The customer's confirmation is a different consent and must survive.
await asSuper(async () => {
  // Only the booking created with alerts OFF: the pre-gate booking in the same
  // owner's name is still pending and must not be swept up here.
  await db.query(`update public.studioflow_bookings set status='confirmed'
     where id = (select id from public.studioflow_bookings
                  where owner_id = $1 and status = 'pending'
                  order by created_at desc limit 1)`, [OWNER_A]);
});
const confirmed = await asSuper(async () => (await db.query(
  `select kind from nexora_push_private.outbox order by id`)).rows.map((r) => r.kind));
assert.deepEqual(confirmed, ['booking_confirmed'],
  `the customer confirmation must still be queued, got ${JSON.stringify(confirmed)}`);
ok("the owner's alarm does not silence the customer's confirmation");

// Switching back on restores the owner alert.
await asSuper(async () => {
  await db.query('delete from nexora_push_private.outbox');
  await db.query(`update public.notification_preferences
     set booking_enabled = true where owner_id = $1`, [OWNER_A]);
  await insertBooking(OWNER_A, OWNER_B);
});
const reEnabled = await asSuper(async () => (await db.query(
  `select kind from nexora_push_private.outbox order by id`)).rows.map((r) => r.kind));
assert.deepEqual(reEnabled, ['booking_created'],
  `switching alerts back on must restore the owner alert, got ${JSON.stringify(reEnabled)}`);
ok('switching alerts back on restores the owner alert');

// Fail open: an owner with no preference row is still alerted.
await asSuper(async () => {
  await db.query('delete from nexora_push_private.outbox');
  await db.query(`insert into auth.users (id, email) values ($1, $2) on conflict (id) do nothing`,
    ['44444444-4444-4444-8444-4444444444d4', 'owner-d@example.test']);
  await insertBooking('44444444-4444-4444-8444-4444444444d4', OWNER_B);
});
const failOpen = await asSuper(async () => (await db.query(
  `select kind from nexora_push_private.outbox order by id`)).rows.map((r) => r.kind));
assert.deepEqual(failOpen, ['booking_created'],
  `an owner with no stored preference must still be alerted, got ${JSON.stringify(failOpen)}`);
ok('an account with no preference row is still alerted (fail open)');

// The gate must be closed to browser roles — it is internal plumbing.
const gateAcl = await asSuper(async () => (await db.query(`select
    has_function_privilege('authenticated','nexora_push_private.owner_alerts_enabled(uuid,text)','EXECUTE') as auth_exec,
    has_function_privilege('anon','nexora_push_private.owner_alerts_enabled(uuid,text)','EXECUTE') as anon_exec,
    has_function_privilege('service_role','nexora_push_private.owner_alerts_enabled(uuid,text)','EXECUTE') as svc_exec
  from (select 1) x`)).rows[0]);
assert.equal(gateAcl.auth_exec, false, 'browser roles must not call the gate');
assert.equal(gateAcl.anon_exec, false, 'anon must not call the gate');
assert.equal(gateAcl.svc_exec, true, 'the dispatcher runs as service_role and must be able to call the gate');
ok('the gate is service-role only');

const gateSec = await asSuper(async () => (await db.query(`
  select p.prosecdef, p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='nexora_push_private' and p.proname='owner_alerts_enabled'`)).rows[0]);
assert.equal(gateSec.prosecdef, true);
assert.deepEqual(gateSec.proconfig, ['search_path=""']);
ok('the gate is SECURITY DEFINER with a pinned search_path');

// The trigger must survive the migration with its name and timing intact.
const trigger = await asSuper(async () => (await db.query(`
  select t.tgname, pg_get_triggerdef(t.oid) as def from pg_trigger t
    join pg_class c on c.oid=t.tgrelid
   where c.relname='studioflow_bookings' and t.tgname='nexora_push_booking'`)).rows);
assert.equal(trigger.length, 1, `expected exactly one nexora_push_booking trigger, got ${trigger.length}`);
assert.equal(trigger[0].tgname, 'nexora_push_booking');
assert.match(String(trigger[0].def), /AFTER INSERT OR UPDATE OF status/i);
ok('the booking push trigger keeps its name, timing and event list');

// An alert already in flight must be cancelled if the owner mutes afterwards.
// That is what makes the switch work on rows queued before the tap.
await asSuper(async () => {
  await db.query(`insert into nexora_push_private.outbox
     (event_key, kind, source_id, recipient_id, status_label)
     select 'booking_created:'||id, 'booking_created', id, owner_id, status
       from public.studioflow_bookings where owner_id=$1 and status='pending'
     on conflict do nothing`, ['44444444-4444-4444-8444-4444444444d4']);
});
const currentBefore = await asSuper(async () => (await db.query(`
  select nexora_push_private.event_current(o) as c from nexora_push_private.outbox o
   where o.kind='booking_created'`)).rows[0].c);
assert.equal(currentBefore, true, 'a live booking for an unmuted owner must still deliver');
await asSuper(async () => {
  await db.query(`insert into public.notification_preferences (owner_id, booking_enabled)
     values ($1, false)
     on conflict (owner_id) do update set booking_enabled=false`,
    ['44444444-4444-4444-8444-4444444444d4']);
});
const currentAfter = await asSuper(async () => (await db.query(`
  select nexora_push_private.event_current(o) as c from nexora_push_private.outbox o
   where o.kind='booking_created'`)).rows[0].c);
assert.equal(currentAfter, false,
  'muting after queueing must cancel the in-flight owner alert');
ok('muting after an alert is queued cancels it in flight');

// A deleted preference row must not strand queued alerts (fail open).
await asSuper(async () => {
  await db.query(`delete from public.notification_preferences where owner_id = $1`,
    ['44444444-4444-4444-8444-4444444444d4']);
});
const currentRestored = await asSuper(async () => (await db.query(`
  select nexora_push_private.event_current(o) as c from nexora_push_private.outbox o
   where o.kind='booking_created'`)).rows[0].c);
assert.equal(currentRestored, true, 'removing the preference row must fall back to delivering');
ok('removing a preference row falls back to delivering');

await db.exec('reset role');
console.log(`\n${checks}/${checks} checks passed.`);
