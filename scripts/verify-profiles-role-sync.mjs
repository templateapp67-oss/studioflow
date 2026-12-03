// Proves the profiles.role migration (supabase/migrations/
// 20261201140000_profiles_role_and_owner_site_state.sql) behaves on a real
// PostgreSQL engine (PGlite):
//   1. legacy profiles keep role = null and are backfilled from auth metadata
//      only when the metadata carries a valid customer/owner value;
//   2. the column only accepts customer, owner or null;
//   3. handle_new_user copies a valid metadata role into the new profile and
//      drops anything else;
//   4. the auth.users update trigger backfills a missing role and never
//      overwrites one that already exists;
//   5. the migration is idempotent (re-applying it changes nothing);
//   6. nothing new is executable by anon/authenticated.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const migration = readFileSync('supabase/migrations/20261201140000_profiles_role_and_owner_site_state.sql', 'utf8');
const id = (n) => `00000000-0000-0000-0000-00000000000${n}`;

const db = new PGlite();

// Pre-migration surface: profiles without a role column, plus the auth schema
// the triggers live on.
await db.exec(`
  create role anon;
  create role authenticated;
  create schema auth;
  create schema studioflow_private;
  create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb);
  create table public.profiles(
    id uuid primary key,
    email text,
    full_name text,
    salon_name text,
    phone_number text,
    phone text,
    whatsapp text,
    city text,
    onboarding_completed boolean not null default false,
    updated_at timestamptz default now()
  );
`);

const seedUser = (uuid, email, metadata) =>
  db.query('insert into auth.users(id, email, raw_user_meta_data) values ($1, $2, $3::jsonb)', [uuid, email, JSON.stringify(metadata)]);
const seedProfile = (uuid, email, fullName, salonName) =>
  db.query('insert into public.profiles(id, email, full_name, salon_name) values ($1, $2, $3, $4)', [uuid, email, fullName, salonName]);
const roleOf = async (uuid) => {
  const row = (await db.query('select role from public.profiles where id = $1', [uuid])).rows[0];
  return row ? row.role : 'missing';
};

// Legacy accounts: an owner, a customer, an account whose metadata role is not
// one of the two supported values, and an account with no metadata at all.
await seedUser(id(1), 'owner@legacy.test', { full_name: 'Legacy Owner', salon_name: 'Legacy Salon', role: 'owner' });
await seedUser(id(2), 'customer@legacy.test', { full_name: 'Legacy Customer', role: 'customer' });
await seedUser(id(3), 'partner@legacy.test', { full_name: 'Legacy Partner', role: 'reseller' });
await seedUser(id(4), 'plain@legacy.test', { full_name: 'Legacy Plain' });
await seedProfile(id(1), 'owner@legacy.test', 'Legacy Owner', 'Legacy Salon');
await seedProfile(id(2), 'customer@legacy.test', 'Legacy Customer', null);
await seedProfile(id(3), 'partner@legacy.test', 'Legacy Partner', null);
await seedProfile(id(4), 'plain@legacy.test', 'Legacy Plain', null);

await db.exec(migration);

assert.equal(await roleOf(id(1)), 'owner', 'an existing owner account is backfilled from its metadata');
assert.equal(await roleOf(id(2)), 'customer', 'an existing customer account is backfilled from its metadata');
assert.equal(await roleOf(id(3)), null, 'an unsupported metadata role is ignored instead of failing the migration');
assert.equal(await roleOf(id(4)), null, 'legacy rows without metadata stay null instead of being guessed');
const column = (await db.query(`
  select is_nullable, column_default, data_type
  from information_schema.columns
  where table_schema = 'public' and table_name = 'profiles' and column_name = 'role'
`)).rows[0];
assert.deepEqual(column, { is_nullable: 'YES', column_default: null, data_type: 'text' },
  'profiles.role is a nullable text column with no default, so legacy rows stay valid');

await assert.rejects(db.query("update public.profiles set role = 'admin' where id = $1", [id(4)]),
  (error) => error.code === '23514', 'only customer and owner are accepted');
await assert.rejects(db.query("update public.profiles set role = 'OWNER' where id = $1", [id(4)]),
  (error) => error.code === '23514', 'the check is case sensitive');
await assert.rejects(db.query("update public.profiles set role = '' where id = $1", [id(4)]),
  (error) => error.code === '23514', 'an empty string is not a role');
await db.query("update public.profiles set role = 'customer' where id = $1", [id(4)]);
await db.query('update public.profiles set role = null where id = $1', [id(4)]);

// New sign-ups: handle_new_user copies the metadata role in the same insert.
await db.exec(`
  create trigger on_auth_user_created
    after insert on auth.users
    for each row execute function public.handle_new_user();
`);
await seedUser(id(5), 'new-owner@signup.test', { full_name: 'New Owner', salon_name: 'New Salon', role: 'owner' });
await seedUser(id(6), 'new-customer@signup.test', { full_name: 'New Customer', role: 'customer' });
await seedUser(id(7), 'new-invalid@signup.test', { full_name: 'New Invalid', role: 'partner' });
await seedUser(id(8), 'new-plain@signup.test', { full_name: 'New Plain' });
assert.equal(await roleOf(id(5)), 'owner', 'a new owner profile carries the role from its sign-up metadata');
assert.equal(await roleOf(id(6)), 'customer', 'a new customer profile carries the role from its sign-up metadata');
assert.equal(await roleOf(id(7)), null, 'an unexpected metadata role does not reach the column');
assert.equal(await roleOf(id(8)), null, 'a sign-up without a role leaves the column null');
assert.equal(
  (await db.query('select salon_name from public.profiles where id = $1', [id(5)])).rows[0].salon_name,
  'New Salon',
  'the existing salon-name insert behaviour is preserved',
);

// The same trigger covers a repeated signup insert (on conflict path).
await db.query("update auth.users set raw_user_meta_data = $1::jsonb where id = $2",
  [JSON.stringify({ full_name: 'New Owner', salon_name: 'New Salon', role: 'customer' }), id(5)]);
assert.equal(await roleOf(id(5)), 'owner', 'an existing role survives a later metadata change');

// Sign-in backfill through auth.updateUser({ data: { role } }).
await db.query("update auth.users set raw_user_meta_data = $1::jsonb where id = $2",
  [JSON.stringify({ full_name: 'New Plain', role: 'owner' }), id(8)]);
assert.equal(await roleOf(id(8)), 'owner', 'signing in backfills a role the profile was missing');
await db.query("update auth.users set raw_user_meta_data = $1::jsonb where id = $2",
  [JSON.stringify({ full_name: 'New Plain', role: 'customer' }), id(8)]);
assert.equal(await roleOf(id(8)), 'owner', 'a second sign-in never rewrites the stored role');
await db.query("update auth.users set raw_user_meta_data = $1::jsonb where id = $2",
  [JSON.stringify({ full_name: 'New Plain', role: 'admin' }), id(8)]);
assert.equal(await roleOf(id(8)), 'owner', 'an invalid metadata role never reaches the column');
await db.query("update auth.users set raw_user_meta_data = $1::jsonb where id = $2",
  [JSON.stringify({ full_name: 'New Plain' }), id(8)]);
assert.equal(await roleOf(id(8)), 'owner', 'deleting the metadata role does not erase the stored role');

// A reviewed role is authoritative: metadata cannot overwrite it.
await db.query("update public.profiles set role = 'customer' where id = $1", [id(5)]);
await db.query("update auth.users set raw_user_meta_data = $1::jsonb where id = $2",
  [JSON.stringify({ full_name: 'New Owner', salon_name: 'New Salon', role: 'owner' }), id(5)]);
assert.equal(await roleOf(id(5)), 'customer', 'a role stored on the profile is never overwritten by metadata');

// Idempotency: the reviewed migration can run twice.
const before = await db.query('select id, role from public.profiles order by id');
await db.exec(migration);
const after = await db.query('select id, role from public.profiles order by id');
assert.deepEqual(after.rows, before.rows, 're-applying the migration changes no stored role');
assert.equal((await db.query('select role from public.profiles where id = $1', [id(5)])).rows[0].role, 'customer',
  're-applying the migration does not reset a reviewed role');

// The trigger functions remain server-only.
for (const signature of ['public.handle_new_user()', 'studioflow_private.sync_profile_role_from_metadata()']) {
  for (const role of ['anon', 'authenticated']) {
    const granted = (await db.query(
      "select has_function_privilege($1::name, $2::text, 'execute') as allowed",
      [role, signature],
    )).rows[0].allowed;
    assert.equal(granted, false, `${role} must not execute ${signature}`);
  }
}

const trigger = (await db.query(`
  select tgname, tgrelid::regclass::text as table_name, tgenabled
  from pg_trigger
  where not tgisinternal and tgname = 'studioflow_profile_role_sync'
`)).rows[0];
assert.deepEqual(trigger, { tgname: 'studioflow_profile_role_sync', table_name: 'auth.users', tgenabled: 'O' },
  'the metadata sync trigger watches auth.users only');

await db.close();
console.log('PASS: profiles.role migration keeps legacy rows null, backfills valid metadata roles, enforces customer/owner, syncs sign-up and sign-in metadata without overwriting a stored role, stays idempotent and adds no grants.');
