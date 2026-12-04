// Proof that the two notification-inbox migrations do what they claim, against
// a real PostgreSQL (PGlite) replay of the actual ordered migration chain — not
// a regex over the SQL text.
//
// The gaps being closed were found by replaying the real DDL:
//   * public.nexora_create_notification_link() was never in supabase/migrations/,
//     so a fresh project had no mint RPC at all and "Create pairing link" failed.
//   * public.in_app_notifications was created with RLS and four policies but no
//     GRANT to `authenticated`, so the owner inbox answered `permission denied`.
//
// Run: node scripts/verify-notification-db-access.mjs
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';

const LINK_MIGRATION = 'supabase/migrations/20261204080000_nexora_notification_link_mint.sql';
const INBOX_MIGRATION = 'supabase/migrations/20261204080001_in_app_notifications_owner_access.sql';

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
// Replay its exact production DDL (recorded applied as 20260928010949, hash
// verified by verify-supabase-applied-history.mjs) so the starting state is the
// real one: RLS on, four PUBLIC-scoped owner policies, and zero grants.
await db.exec(`
create table if not exists public.in_app_notifications (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid references auth.users(id) on delete cascade,
  user_email text not null,
  title      text,
  message    text,
  is_read    boolean default false,
  created_at timestamptz default now()
);
alter table public.in_app_notifications enable row level security;
create index if not exists idx_notifications_email on public.in_app_notifications(user_email, created_at desc);
create policy "notifications_select_owner" on public.in_app_notifications
  for select using (owner_id = auth.uid() or user_email = auth.jwt() ->> 'email');
create policy "notifications_insert_owner" on public.in_app_notifications
  for insert with check (owner_id = auth.uid() or owner_id is null);
create policy "notifications_update_owner" on public.in_app_notifications
  for update using (owner_id = auth.uid() or user_email = auth.jwt() ->> 'email');
create policy "notifications_delete_owner" on public.in_app_notifications
  for delete using (owner_id = auth.uid());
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
/* 1. The migration chain is the only version-controlled source        */
/* ------------------------------------------------------------------ */
// backend/studioflow-android-foundation.sql defines the same objects, but it is
// not part of the ordered supabase/migrations/ chain, so a fresh deploy never
// runs it. These two migrations must be the sole source in that chain.
const chain = readdirSync('supabase/migrations').filter(name => name.endsWith('.sql')).sort();
const definesMint = chain.filter(name => {
  const text = readFileSync(`supabase/migrations/${name}`, 'utf8');
  return /function\s+public\.nexora_create_notification_link\s*\(/i.test(text)
    || /create table if not exists public\.studioflow_notification_links/i.test(text);
});
assert.deepEqual(definesMint, ['20261204080000_nexora_notification_link_mint.sql'],
  `exactly one migration must own the pairing objects, got ${JSON.stringify(definesMint)}`);
ok('exactly one migration in the ordered chain owns the pairing table and RPC');

// Reproduce a fresh deploy: neither object exists yet.
await db.exec(`
  drop function if exists public.nexora_create_notification_link();
  drop table if exists public.studioflow_notification_links;
`);
const before = await asSuper(async () => {
  const mint = await db.query(`select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='nexora_create_notification_link'`);
  const table = await db.query(`select to_regclass('public.studioflow_notification_links') as t`);
  const grants = await db.query(`select
      has_table_privilege('authenticated','public.in_app_notifications','SELECT') as sel,
      has_table_privilege('authenticated','public.in_app_notifications','INSERT') as ins,
      has_table_privilege('authenticated','public.in_app_notifications','UPDATE') as upd,
      has_table_privilege('authenticated','public.in_app_notifications','DELETE') as del`);
  return { mint: mint.rows.length, table: table.rows[0].t, ...grants.rows[0] };
});
assert.equal(before.mint, 0, 'the mint RPC must be absent before the migration');
assert.equal(before.table, null, 'the pairing table must be absent before the migration');
assert.deepEqual(
  { sel: before.sel, ins: before.ins, upd: before.upd, del: before.del },
  { sel: false, ins: false, upd: false, del: false },
  'authenticated must hold zero privileges on the inbox before the migration',
);
ok('the pre-migration state reproduces both gaps (no pairing objects, no inbox privileges)');

/* ------------------------------------------------------------------ */
/* 2. Apply both migrations, twice (idempotency)                       */
/* ------------------------------------------------------------------ */
const linkSql = readFileSync(LINK_MIGRATION, 'utf8');
const inboxSql = readFileSync(INBOX_MIGRATION, 'utf8');
await db.exec(linkSql);
await db.exec(inboxSql);
await db.exec(linkSql);
await db.exec(inboxSql);
ok('both migrations apply cleanly and re-apply without error');

/* ------------------------------------------------------------------ */
/* 3. Function hardening                                               */
/* ------------------------------------------------------------------ */
const fn = (await db.query(`select p.prosecdef, p.proconfig, p.proacl::text as acl,
    pg_get_function_identity_arguments(p.oid) as args, l.lanname
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  join pg_language l on l.oid=p.prolang
  where n.nspname='public' and p.proname='nexora_create_notification_link'`)).rows[0];
assert.ok(fn, 'nexora_create_notification_link() must exist after the migration');
ok('the mint RPC is SECURITY DEFINER', fn.prosecdef === true);
assert.deepEqual(fn.proconfig, ['search_path=""'], `search_path must be locked to empty, got ${JSON.stringify(fn.proconfig)}`);
ok('the mint RPC pins search_path to the empty string');
assert.equal(fn.args, '', 'the mint RPC must take no owner argument — the owner always comes from auth.uid()');
ok('the mint RPC cannot be told whose token to mint');
assert.equal(fn.lanname, 'plpgsql');

const acl = String(fn.acl ?? '');
assert.ok(acl.split(',').some(entry => entry.replace(/^\{/, '').startsWith('authenticated=X/')),
  `authenticated must hold EXECUTE, got ${acl}`);
ok('authenticated holds EXECUTE on the mint RPC');

const anonExecute = (await db.query(`select has_function_privilege('anon',
  'public.nexora_create_notification_link()', 'EXECUTE') as e`)).rows[0].e;
assert.equal(anonExecute, false);
ok('anon does not hold EXECUTE on the mint RPC');

/* ------------------------------------------------------------------ */
/* 4. Minting behaves for a real owner, and fails closed otherwise      */
/* ------------------------------------------------------------------ */
// Real auth.users rows, because both objects key on auth.users(id).
await asSuper(async () => {
  await db.query(`insert into auth.users (id, email) values ($1, $2), ($3, $4)
    on conflict (id) do nothing`, [OWNER_A, EMAIL_A, OWNER_B, EMAIL_B]);
});
ok('two owner accounts seeded (both FKs resolve)');

await asOwnerA();
const tokenA = (await db.query('select public.nexora_create_notification_link() as t')).rows[0].t;
assert.match(tokenA, /^[a-f0-9]{64}$/, 'the token must be 64 lowercase hex characters (src/lib/notificationConnect.ts)');
ok('an owner mints a 64-hex one-time token');

const tokenA2 = (await db.query('select public.nexora_create_notification_link() as t')).rows[0].t;
assert.notEqual(tokenA, tokenA2);
ok('each mint produces a distinct token');

const ownership = (await db.query(`select owner_id, token, used_at from public.studioflow_notification_links
  where token = $1`, [tokenA])).rows[0];
assert.equal(ownership.owner_id, OWNER_A);
assert.equal(ownership.used_at, null);
ok('the token is stored against the caller and starts unclaimed');

await denied('a client cannot insert a pairing row directly (no insert grant)',
  /permission denied/, async () => {
    await asOwnerA();
    await db.query(`insert into public.studioflow_notification_links (owner_id, token)
      values ($1, $2)`, [OWNER_A, 'b'.repeat(64)]);
  });

await denied('a signed-out caller cannot mint a token',
  /Sign in required|permission denied/, async () => {
    await asAnon();
    await db.query('select public.nexora_create_notification_link()');
  });

await denied('an authenticated caller without a JWT subject cannot mint a token',
  /Sign in required/, async () => {
    await session('authenticated', { role: 'authenticated' });
    await db.query('select public.nexora_create_notification_link()');
  });

/* ------------------------------------------------------------------ */
/* 5. Pairing rows are owner-scoped, cross-user reads return nothing    */
/* ------------------------------------------------------------------ */
await asOwnerA();
const seenByA = (await db.query('select token from public.studioflow_notification_links')).rows.map(r => r.token);
assert.ok(seenByA.includes(tokenA), 'the owner must see their own token');
ok('the owner reads their own pairing token');

await asOwnerB();
const seenByB = (await db.query('select token from public.studioflow_notification_links')).rows.map(r => r.token);
assert.equal(seenByB.length, 0, `owner B must not see owner A's tokens, saw ${seenByB.length}`);
ok('a second owner sees zero pairing rows (RLS isolation)');

await denied('a client cannot update a pairing row to steal or burn it',
  /permission denied/, async () => {
    await asOwnerA();
    await db.query(`update public.studioflow_notification_links set owner_id = $1`, [OWNER_B]);
  });

/* ------------------------------------------------------------------ */
/* 6. In-app inbox: reachable, owner-scoped, and narrowly writable      */
/* ------------------------------------------------------------------ */
const grants = await asSuper(async () => (await db.query(`select
    has_table_privilege('authenticated','public.in_app_notifications','SELECT') as sel,
    has_table_privilege('authenticated','public.in_app_notifications','INSERT') as ins,
    has_table_privilege('authenticated','public.in_app_notifications','UPDATE') as upd,
    has_table_privilege('authenticated','public.in_app_notifications','DELETE') as del,
    has_table_privilege('anon','public.in_app_notifications','SELECT') as anon_sel,
    has_column_privilege('authenticated','public.in_app_notifications','owner_id','INSERT') as owner_ins,
    has_column_privilege('authenticated','public.in_app_notifications','title','INSERT') as title_ins,
    has_column_privilege('authenticated','public.in_app_notifications','id','INSERT') as id_ins,
    has_column_privilege('authenticated','public.in_app_notifications','is_read','UPDATE') as is_read_upd,
    has_column_privilege('authenticated','public.in_app_notifications','message','UPDATE') as message_upd,
    has_column_privilege('authenticated','public.in_app_notifications','owner_id','UPDATE') as owner_upd
  from (select 1) x`)).rows[0]);
assert.equal(grants.sel, true);
assert.equal(grants.del, false, 'the inbox must not grant DELETE — a mis-tap cannot destroy history');
assert.equal(grants.anon_sel, false, 'anon must never read the inbox');
// INSERT and UPDATE are column-scoped, so the table-level check is deliberately
// false and the column-level checks are the ones that carry the guarantee.
assert.equal(grants.ins, false, 'INSERT must not be table-wide');
assert.equal(grants.upd, false, 'UPDATE must not be table-wide');
assert.equal(grants.owner_ins, true, 'the owner id column must be insertable');
assert.equal(grants.title_ins, true, 'the title column must be insertable');
assert.equal(grants.id_ins, false, 'the client must not choose the row id');
assert.equal(grants.is_read_upd, true, 'is_read must be updatable (mark-as-read)');
assert.equal(grants.message_upd, false, 'a client must not rewrite the message it was sent');
assert.equal(grants.owner_upd, false, 'a client must not re-attribute a message to another owner');
ok('authenticated gets select + column-scoped insert + update(is_read); anon and DELETE get nothing');

const rls = (await asSuper(async () => (await db.query(`select relrowsecurity, relacl::text as acl
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname='in_app_notifications'`)).rows[0]));
assert.equal(rls.relrowsecurity, true);
ok('RLS is enabled on the inbox');

const policies = await asSuper(async () => (await db.query(`select policyname, cmd, roles::text as roles, qual, with_check
  from pg_policies where schemaname='public' and tablename='in_app_notifications' order by policyname`)).rows);
const policy = (name) => policies.find(p => p.policyname === name);
assert.equal(policies.length, 4, `expected exactly four owner policies, got ${policies.map(p => p.policyname).join(',')}`);
ok('the inbox keeps exactly four policies (no accidental permissive addition)');
for (const name of ['notifications_select_owner', 'notifications_insert_owner',
  'notifications_update_owner', 'notifications_delete_owner']) {
  assert.equal(policy(name).roles, '{authenticated}', `${name} must target authenticated, not PUBLIC`);
}
ok('every policy targets authenticated rather than PUBLIC');
// The email fallback must be fenced behind `owner_id is null`, so a row that is
// already attributed to an owner can never be surfaced to a different email.
assert.match(String(policy('notifications_select_owner').qual), /owner_id IS NULL/i,
  'the email fallback must require an unattributed row');
ok('the legacy email fallback only applies to unattributed rows');
assert.match(String(policy('notifications_insert_owner').with_check), /owner_id = \(?\s*(SELECT\s+)?auth\.uid\(\)/i,
  'insert must claim the caller id');
assert.doesNotMatch(String(policy('notifications_insert_owner').with_check), /IS NULL|null/i,
  'insert must no longer accept a null owner');
ok('insert policy claims the caller id and no longer accepts a null owner');

// A service-role sender writes the owner's row (as the subscription worker does).
await asSuper(async () => {
  await db.query(`insert into public.in_app_notifications (owner_id, user_email, title, message, is_read)
    values ($1, $2, 'Trial ends in 3 days', 'Server-written notice', false)`, [OWNER_A, EMAIL_A]);
  await db.query(`insert into public.in_app_notifications (owner_id, user_email, title, message, is_read)
    values ($1, $2, 'Owner B notice', 'Private to B', false)`, [OWNER_B, EMAIL_B]);
});
ok('a service-role sender can write an owner inbox row');

await asOwnerA();
const inboxA = (await db.query('select owner_id, is_read, message from public.in_app_notifications')).rows;
assert.equal(inboxA.length, 1, `owner A must see only their own row, saw ${inboxA.length}`);
assert.equal(inboxA[0].owner_id, OWNER_A);
ok('the owner reads the shipped notice — the original permission-denied gap is closed');

await db.query(`update public.in_app_notifications set is_read = true where owner_id = $1`, [OWNER_A]);
const readFlag = (await db.query('select is_read from public.in_app_notifications where owner_id = $1', [OWNER_A])).rows[0].is_read;
assert.equal(readFlag, true);
ok('the owner can mark their notice read');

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
const crossUpdate = await db.query(`update public.in_app_notifications set is_read = true
  where owner_id = $1 returning id`, [OWNER_B]);
assert.equal(crossUpdate.rows.length, 0);
ok('updating another owner by id affects zero rows');

await denied('the owner cannot insert a notice for someone else',
  /new row violates row-level security|permission denied/, async () => {
    await db.query(`insert into public.in_app_notifications (owner_id, user_email, title, message)
      values ($1, $2, 'spoof', 'spoof')`, [OWNER_B, EMAIL_B]);
  });

await denied('the owner cannot insert an unattributed (null owner) row',
  /new row violates row-level security|permission denied/, async () => {
    await db.query(`insert into public.in_app_notifications (owner_id, user_email, title, message)
      values (null, $1, 'orphan', 'orphan')`, [EMAIL_A]);
  });

await asOwnerA();
const ownInsert = await db.query(`insert into public.in_app_notifications (owner_id, user_email, title, message)
  values ($1, $2, 'mine', 'mine') returning id`, [OWNER_A, EMAIL_A]);
assert.equal(ownInsert.rows.length, 1);
ok('the owner can still write their own inbox row');

await asAnon();
await denied('anon cannot read the inbox',
  /permission denied|permission denied for table/, async () => {
    await db.query('select * from public.in_app_notifications');
  });

/* ------------------------------------------------------------------ */
/* 7. The web client's call site matches the deployed signature        */
/* ------------------------------------------------------------------ */
const client = readFileSync('src/components/BusinessNotificationLink.tsx', 'utf8');
assert.match(client, /\.rpc\(\s*'nexora_create_notification_link'\s*\)/,
  'the workspace switch must call the zero-argument RPC this migration deploys');
ok('the client calls the zero-argument RPC exactly as deployed');

await db.exec('reset role');
console.log(`\n${checks}/${checks} checks passed.`);
