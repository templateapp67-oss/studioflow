import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const ownerOne = '00000000-0000-0000-0000-000000000001';
const ownerTwo = '00000000-0000-0000-0000-000000000002';
const ownerThree = '00000000-0000-0000-0000-000000000003';
const insert = (id, name, salon) => db.query('insert into public.profiles values ($1, $2, $3)', [id, name, salon]);
const names = async (name, salon) => (await db.query(
  'select public.studioflow_owner_signup_name_availability($1, $2) as result', [name, salon],
)).rows[0].result;
const conflict = (field) => (error) => error.code === '23505' && error.message === 'studioflow_owner_signup_' + field + '_taken';

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create schema studioflow_private;
    grant usage on schema studioflow_private to anon;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create table public.profiles (id uuid primary key, full_name text, salon_name text);
  `);
  await insert(ownerOne, 'Anita Shah', 'Royal Salon');
  await insert(ownerTwo, ' anita  shah ', 'ROYAL  SALON');
  const migration = readFileSync('supabase/migrations/20261201120000_studioflow_owner_signup_name_uniqueness.sql', 'utf8');
  const availabilityStart = migration.indexOf('create function public.studioflow_owner_signup_name_availability');
  assert.notEqual(availabilityStart, -1, 'owner signup name availability RPC exists in the migration');
  const availabilityBodyStart = migration.indexOf('as $', availabilityStart);
  const availabilityBodyEnd = migration.indexOf('$;', availabilityBodyStart + 5);
  assert.ok(availabilityBodyStart > availabilityStart && availabilityBodyEnd > availabilityBodyStart,
    'owner signup name availability RPC has a bounded SQL body');
  const availabilitySignature = migration.slice(availabilityStart, availabilityBodyStart);
  const availabilityBody = migration.slice(availabilityBodyStart + 5, availabilityBodyEnd);
  assert.match(availabilitySignature, /returns jsonb language sql stable security definer/i,
    'owner signup name availability RPC remains a stable SQL read');
  assert.doesNotMatch(availabilityBody, /\\b(insert|update|delete|merge|call|nextval)\\b/i,
    'owner signup name availability RPC must not mutate data');
  await db.exec(migration);

  await db.exec('set role anon');
  assert.deepEqual(await names('  ANITA  SHAH ', ' royal salon  '), { full_name_taken: true, salon_name_taken: true });
  await assert.rejects(db.query('select * from studioflow_private.owner_signup_name_claims'), { code: '42501' });
  await db.exec('reset role');

  await assert.rejects(insert(ownerThree, 'ANITA SHAH', 'Another Salon'), conflict('full_name'));
  await assert.rejects(insert(ownerThree, 'Different Owner', ' royal  salon '), conflict('salon_name'));
  assert.deepEqual(await names('Different Owner', 'Another Salon'), { full_name_taken: false, salon_name_taken: false },
    'a rejected salon claim must roll back the full-name claim');

  await insert(ownerThree, 'Anita Shah', null);
  await assert.rejects(db.query('update public.profiles set salon_name = $1 where id = $2', ['Another Salon', ownerThree]), conflict('full_name'));
  await db.query("update public.profiles set full_name = ' ANITA   SHAH ' where id = $1", [ownerOne]);
  await db.query('delete from public.profiles where id = $1', [ownerOne]);
  assert.deepEqual(await names('Anita Shah', 'Royal Salon'), { full_name_taken: true, salon_name_taken: true });
  await db.query('delete from public.profiles where id = $1', [ownerTwo]);
  assert.deepEqual(await names('Anita Shah', 'Royal Salon'), { full_name_taken: false, salon_name_taken: false });
  await db.query("update public.profiles set salon_name = 'Royal Salon' where id = $1", [ownerThree]);

  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [ownerThree]);
  await db.exec('set role authenticated');
  assert.deepEqual(await names('anita shah', 'royal salon'), { full_name_taken: false, salon_name_taken: false },
    'an authenticated owner may retain their own names');
  await db.exec('reset role');
  console.log('PASS: owner name claims normalize input, prevent duplicate inserts and updates, preserve legacy profiles, and expose availability only.');
} finally {
  await db.close();
}
