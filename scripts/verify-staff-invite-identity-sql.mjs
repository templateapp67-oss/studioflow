import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const migrationFile = 'supabase/migrations/20261229090000_studioflow_staff_invite_identity_binding.sql';
const migration = readFileSync(migrationFile, 'utf8');
const db = new PGlite({ extensions: { pgcrypto } });
const owner = '11111111-1111-4111-8111-111111111111';
const staff = '22222222-2222-4222-8222-222222222222';
const otherStaff = '33333333-3333-4333-8333-333333333333';
const legacyCaller = '44444444-4444-4444-8444-444444444444';
const token = (character) => character.repeat(64);
const hash = (value) => `encode(extensions.digest('${value}', 'sha256'), 'hex')`;

async function role(name) {
  await db.exec(`reset role; set role ${name};`);
}
async function session(user) {
  await role('authenticated');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user]);
}
async function superuser() {
  await role('postgres');
  await db.query("select set_config('request.jwt.claim.sub', '', false)");
}

try {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin;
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
    grant usage on schema auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;

    create table public.studioflow_accounts(user_id uuid primary key, draft jsonb);
    create table public.studioflow_staff_invites(
      id uuid primary key default gen_random_uuid(),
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
      id uuid primary key default gen_random_uuid(),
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
      language sql stable as $$ select '{"limits":{"active_staff":{"maximum":10}}}'::jsonb $$;

    insert into public.studioflow_accounts(user_id, draft) values
      ('${owner}', '{"stylists":[{"id":"staff-1","name":"Asha"},{"id":"staff-2","name":"Mira"}]}'::jsonb);
    insert into auth.users(id, email, email_confirmed_at) values
      ('${owner}', 'owner@example.test', now()),
      ('${staff}', 'invitee@example.test', null),
      ('${otherStaff}', 'other@example.test', now()),
      ('${legacyCaller}', 'legacy@example.test', now());

    -- These rows predate the guard and must remain readable as legacy data,
    -- while their acceptance is rejected by the replacement RPC.
    insert into public.studioflow_staff_invites
      (owner_id, staff_id, staff_name, email, phone, role, all_branches, token_hash, expires_at, created_by)
    values
      ('${owner}', 'legacy-phone', 'Phone Only', null, '+919999999999', 'Receptionist', true, ${hash(token('1'))}, now() + interval '1 day', '${owner}'),
      ('${owner}', 'legacy-none', 'No Identity', null, null, 'Receptionist', true, ${hash(token('2'))}, now() + interval '1 day', '${owner}');
  `);

  // The migration is transactional and deliberately replay-safe.
  await db.exec(migration);
  await db.exec(migration);
  assert.match(migration, /for update/i, 'the invite row is locked before the claim');
  assert.match(migration, /email_confirmed_at/, 'acceptance requires a confirmed Auth email');

  await superuser();
  await assert.rejects(
    db.exec(`insert into public.studioflow_staff_invites
      (owner_id, staff_id, phone, token_hash, expires_at)
      values ('${owner}', 'bad-phone', '+919999999999', ${hash(token('3'))}, now() + interval '1 day')`),
    /Phone-only staff invites are not supported/,
  );
  await assert.rejects(
    db.exec(`insert into public.studioflow_staff_invites
      (owner_id, staff_id, token_hash, expires_at)
      values ('${owner}', 'bad-none', ${hash(token('4'))}, now() + interval '1 day')`),
    /must have an email identity binding/,
  );

  await session(owner);
  await assert.rejects(
    db.query('select public.studioflow_staff_invite_create($1,$2,$3,$4,$5,$6,$7)', [
      'staff-1', 'Receptionist', [], null, '+919999999999', 7, true,
    ]),
    /Phone-only staff invites are not supported/,
  );
  await assert.rejects(
    db.query('select public.studioflow_staff_invite_create($1,$2,$3,$4,$5,$6,$7)', [
      'staff-1', 'Receptionist', [], null, null, 7, true,
    ]),
    /Add an email address/,
  );

  const created = await db.query(
    'select public.studioflow_staff_invite_create($1,$2,$3,$4,$5,$6,$7) as result',
    ['staff-1', 'Receptionist', [], 'Invitee@Example.test', '+919999999999', 7, true],
  );
  const invite = created.rows[0].result;
  assert.equal(invite.email, 'invitee@example.test', 'the creator canonicalizes the login email');
  assert.equal(invite.status, 'pending');

  // An unconfirmed Auth email cannot claim, even when its text matches.
  await session(staff);
  await assert.rejects(
    db.query('select public.studioflow_staff_invite_accept($1)', [invite.token]),
    /confirmed email address/,
  );
  await superuser();
  await db.query("update auth.users set email=' OTHER@example.test ', email_confirmed_at=now() where id=$1", [staff]);
  await session(staff);
  await assert.rejects(
    db.query('select public.studioflow_staff_invite_accept($1)', [invite.token]),
    /sent to/,
  );
  await superuser();
  await db.query("update auth.users set email=' INVITEE@example.test ', email_confirmed_at=now() where id=$1", [staff]);
  await session(staff);
  const accepted = await db.query('select public.studioflow_staff_invite_accept($1) as result', [invite.token]);
  assert.equal(accepted.rows[0].result.redirectTo, '/staff');
  await assert.rejects(
    db.query('select public.studioflow_staff_invite_accept($1)', [invite.token]),
    /already been used/,
    'a second caller cannot claim the same invite',
  );
  await superuser();
  const membership = await db.query('select count(*)::int as count from public.studioflow_staff_members where owner_id=$1 and staff_id=$2', [owner, 'staff-1']);
  assert.equal(membership.rows[0].count, 1, 'repeat acceptance cannot duplicate membership');

  // Legacy phone-only and identity-less links fail closed, and anonymous lookup
  // exposes only a small identityError signal rather than the phone number.
  await session(legacyCaller);
  await assert.rejects(db.query('select public.studioflow_staff_invite_accept($1)', [token('1')]), /Phone-only/);
  await assert.rejects(db.query('select public.studioflow_staff_invite_accept($1)', [token('2')]), /no identity binding/);
  await role('anon');
  const phoneLookup = await db.query('select public.studioflow_staff_invite_lookup($1) as result', [token('1')]);
  assert.equal(phoneLookup.rows[0].result.identityError, 'phone_only');
  assert.equal(phoneLookup.rows[0].result.phone, undefined, 'lookup does not expose the phone contact');
  const missingLookup = await db.query('select public.studioflow_staff_invite_lookup($1) as result', [token('2')]);
  assert.equal(missingLookup.rows[0].result.identityError, 'missing');

  console.log('PASS: staff invite identity guard, confirmed-email binding, legacy fail-closed lookup/acceptance and replay safety (PGlite). Run verify-staff-invite-postgres-concurrency.mjs with a disposable loopback server for the real multi-session race.');
} finally {
  await db.close();
}
