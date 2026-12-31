// Real multi-session PostgreSQL race for staff invite acceptance.
//
// This is deliberately separate from the PGlite contract fixture: PGlite has
// one connection and cannot prove row-lock behavior between PostgreSQL sessions.
// The input must be a disposable, loopback-only superuser server. The test
// creates a random database, uses synthetic identities only, and never connects
// to Supabase or customer data.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';

const input = process.env.STUDIOFLOW_TEST_POSTGRES_URL;
if (!input) {
  throw new Error('Set STUDIOFLOW_TEST_POSTGRES_URL to a disposable loopback PostgreSQL server.');
}
const url = new URL(input);
assert.ok(['postgres:', 'postgresql:'].includes(url.protocol), 'a PostgreSQL URL is required');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'refusing a non-loopback PostgreSQL host');
assert.equal(url.pathname, '/postgres', 'connect to the postgres maintenance database');
assert.equal(process.env.STUDIOFLOW_DISPOSABLE_POSTGRES, 'yes', 'explicitly acknowledge that the server is disposable');

const migration = readFileSync('supabase/migrations/20261229090000_studioflow_staff_invite_identity_binding.sql', 'utf8');
const database = `studioflow_staff_race_${crypto.randomUUID().replace(/-/g, '')}`;
const databaseUrl = new URL(url);
databaseUrl.pathname = `/${database}`;
const admin = new pg.Client({ connectionString: url.toString() });
const clients = [];
let databaseCreated = false;
const createdRoles = [];
const roleLock = 'studioflow-disposable-test-roles';

async function connect() {
  const client = new pg.Client({ connectionString: databaseUrl.toString() });
  await client.connect();
  clients.push(client);
  await client.query("set statement_timeout = '15s'; set lock_timeout = '10s'");
  return client;
}

async function asStaff(client, user) {
  await client.query('reset role');
  await client.query("select set_config('request.jwt.claim.sub', $1, false)", [user]);
  await client.query('set role authenticated');
}

async function waitForLockWaits(observer, pids) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const result = await observer.query(`
      select pid, wait_event_type, pg_blocking_pids(pid) as blockers
      from pg_stat_activity
      where pid = any($1::int[]) and wait_event_type = 'Lock'
    `, [pids]);
    if (result.rows.length === pids.length && result.rows.every((row) => row.blockers.length > 0)) return;
    await delay(25);
  }
  throw new Error('the two acceptance sessions did not both wait on the competing invite row lock');
}

try {
  await admin.connect();
  const metadata = (await admin.query(`
    select current_database() as database, current_user as role,
      (select rolsuper from pg_roles where rolname = current_user) as superuser,
      current_setting('server_version_num')::int as version,
      inet_server_addr()::text as address
  `)).rows[0];
  assert.equal(metadata.database, 'postgres');
  assert.equal(metadata.superuser, true, 'a disposable superuser is required');
  assert.ok(metadata.version >= 150000, `PostgreSQL 15+ is required, received ${metadata.version}`);
  assert.ok(['127.0.0.1', '127.0.0.1/32', '::1', '::1/128'].includes(metadata.address), 'the server itself must be loopback');

  // The other disposable PostgreSQL suites use the same cluster-wide role lock.
  await admin.query('set lock_timeout = 90000');
  await admin.query('select pg_advisory_lock(hashtext($1))', [roleLock]);
  await admin.query('reset lock_timeout');
  for (const role of ['anon', 'authenticated', 'service_role']) {
    if (!(await admin.query('select 1 from pg_roles where rolname = $1', [role])).rowCount) {
      await admin.query(`create role ${role} nologin`);
      createdRoles.push(role);
    }
  }
  await admin.query(`create database ${database}`);
  databaseCreated = true;

  const setup = await connect();
  await setup.query(`
    create schema auth;
    create schema extensions;
    create extension pgcrypto with schema extensions;
    create table auth.users(
      id uuid primary key,
      email text,
      email_confirmed_at timestamptz
    );
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth, extensions, public to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;

    create table public.studioflow_accounts(user_id uuid primary key, draft jsonb);
    create table public.studioflow_staff_invites(
      id uuid primary key default extensions.gen_random_uuid(),
      owner_id uuid not null,
      staff_id text not null,
      staff_name text,
      email text,
      phone text,
      role text,
      branch_ids text[] not null default '{}',
      all_branches boolean not null default false,
      token_hash text not null unique,
      status text not null default 'pending',
      expires_at timestamptz not null,
      created_by uuid,
      last_sent_at timestamptz,
      revoked_at timestamptz,
      accepted_by uuid,
      accepted_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create table public.studioflow_staff_members(
      id uuid primary key default extensions.gen_random_uuid(),
      owner_id uuid not null,
      user_id uuid not null,
      staff_id text not null,
      role text,
      branch_ids text[] not null default '{}',
      all_branches boolean not null default false,
      invite_id uuid,
      is_active boolean not null default true,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      constraint studioflow_staff_members_unique_staff unique(owner_id, staff_id)
    );
    create schema studioflow_commercial;
    create function public.studioflow_normalize_staff_access_role(p_role text) returns text
      language sql immutable as $$ select coalesce(p_role, 'Service Provider (Assigned)') $$;
    create function public.studioflow_staff_role_permissions(p_role text) returns text[]
      language sql immutable as $$ select array[]::text[] $$;
    create function public.studioflow_active_branch_ids(p_owner uuid, p_branch_ids text[]) returns text[]
      language sql immutable as $$ select coalesce(p_branch_ids, '{}'::text[]) $$;
    create function studioflow_commercial.effective_entitlements(p_owner uuid) returns jsonb
      language sql stable as $$ select null::jsonb $$;

    insert into public.studioflow_accounts(user_id, draft) values
      ('11111111-1111-4111-8111-111111111111',
       '{"stylists":[{"id":"staff-1","name":"Asha"}]}'::jsonb);
    insert into auth.users(id, email, email_confirmed_at) values
      ('11111111-1111-4111-8111-111111111111', 'owner@example.test', now()),
      ('22222222-2222-4222-8222-222222222222', 'invitee@example.test', now());
  `);

  // Apply the actual migration twice to check replay as well as execution on a
  // real PostgreSQL server, before any synthetic invite is created.
  await setup.query(migration);
  await setup.query(migration);

  const owner = '11111111-1111-4111-8111-111111111111';
  const staff = '22222222-2222-4222-8222-222222222222';
  await asStaff(setup, owner);
  const created = await setup.query(
    'select public.studioflow_staff_invite_create($1,$2,$3,$4,$5,$6,$7) as result',
    ['staff-1', 'Receptionist', [], 'Invitee@Example.test', '+919999999999', 7, true],
  );
  await setup.query('reset role');
  await setup.query("select set_config('request.jwt.claim.sub', '', false)");
  const invite = created.rows[0].result;
  assert.equal(invite.email, 'invitee@example.test');

  // Hold the row lock in a third session. Both independent accept calls must
  // wait; releasing the lock then lets exactly one transaction claim the invite.
  const blocker = await connect();
  const first = await connect();
  const second = await connect();
  const firstPid = (await first.query('select pg_backend_pid() as pid')).rows[0].pid;
  const secondPid = (await second.query('select pg_backend_pid() as pid')).rows[0].pid;
  await blocker.query('begin');
  await blocker.query(
    'select id from public.studioflow_staff_invites where token_hash = encode(extensions.digest($1, \'sha256\'), \'hex\') for update',
    [invite.token],
  );
  await asStaff(first, staff);
  await asStaff(second, staff);
  const firstAccept = first.query('select public.studioflow_staff_invite_accept($1)', [invite.token])
    .then((value) => ({ value }), (error) => ({ error }));
  const secondAccept = second.query('select public.studioflow_staff_invite_accept($1)', [invite.token])
    .then((value) => ({ value }), (error) => ({ error }));
  await waitForLockWaits(setup, [firstPid, secondPid]);
  await blocker.query('commit');
  const outcomes = await Promise.all([firstAccept, secondAccept]);
  assert.equal(outcomes.filter((outcome) => outcome.value).length, 1, 'exactly one independent session may accept the invite');
  const loser = outcomes.find((outcome) => outcome.error);
  assert.ok(loser?.error, 'the losing session must fail closed');
  assert.match(loser.error.message, /already been used|already used|expired/, 'the loser sees the accepted/expired invite');

  const state = (await setup.query(`
    select i.status, i.accepted_by,
      (select count(*)::int from public.studioflow_staff_members m
       where m.owner_id = i.owner_id and m.staff_id = i.staff_id) as memberships
    from public.studioflow_staff_invites i where i.id = $1
  `, [invite.inviteId])).rows[0];
  assert.equal(state.status, 'accepted');
  assert.equal(state.accepted_by, staff);
  assert.equal(state.memberships, 1, 'the race creates only one membership');
  console.log('PASS: two independent PostgreSQL sessions race the same staff invite; one wins and one fails closed, leaving one membership.');
} finally {
  for (const client of clients.reverse()) {
    try { await client.end(); } catch { /* best-effort cleanup */ }
  }
  try { await admin.end(); } catch { /* best-effort cleanup */ }
  // Reconnect only for cleanup if the test failed before the admin connection
  // was closed; normally the maintenance connection is still available above.
  // The embedded/disposable server is expected to be torn down by its owner.
  if (databaseCreated) {
    const cleanup = new pg.Client({ connectionString: url.toString() });
    try {
      await cleanup.connect();
      await cleanup.query(`drop database if exists ${database}`);
      for (const role of createdRoles) await cleanup.query(`drop role if exists ${role}`);
    } catch (error) {
      console.error(`Cleanup warning: ${error.message}`);
    } finally {
      await cleanup.end().catch(() => {});
    }
  }
}
