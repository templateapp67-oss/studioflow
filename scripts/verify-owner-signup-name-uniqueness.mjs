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
  assert.doesNotMatch(availabilityBody, /\b(insert|update|delete|merge|call|nextval)\b/i,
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
  // Exercise the workspace path too: the same save RPC used by the editor
  // must accept an unchanged owner claim and roll back a conflicting rename.
  await db.exec(`
    alter table public.profiles add column phone_number text, add column phone text,
      add column whatsapp text, add column city text, add column postal_code text, add column updated_at timestamptz;
    create table public.studioflow_accounts (
      user_id uuid primary key, draft jsonb, template_id text, revision integer, updated_at timestamptz
    );
    create table public.studioflow_websites (owner_id uuid, slug text, content jsonb, published_at timestamptz);
    create function public.update_my_onboarding_progress(text) returns void
      language plpgsql as $$begin return; end$$;
    grant usage on schema studioflow_private to authenticated;
  `);
  const saveSql = readFileSync('supabase/migrations/20261011015904_studioflow_shared_dashboard_website_content.sql', 'utf8');
  await db.exec(saveSql.slice(0, saveSql.indexOf('create or replace function studioflow_private.publish()')));
  await insert(ownerOne, 'Neha Owner', 'Taken Salon');
  await db.query("insert into public.studioflow_accounts (user_id,draft,revision) values ($1,'{}',1)", [ownerThree]);
  const save = (businessName, revision) => db.query('select public.studioflow_save_workspace($1,$2) as result', [{
    profile: { businessName, ownerName: 'Anita Shah', businessType: 'hair_salon' },
    services: [], stylists: [],
  }, revision]);
  await db.exec('set role authenticated');
  assert.equal((await save('  ROYAL  SALON ', 1)).rows[0].result.revision, 2);
  await assert.rejects(save('Taken Salon', 2), conflict('salon_name'));
  assert.equal((await save('Available Salon', 2)).rows[0].result.revision, 3,
    'the failed claim rolls back the draft and leaves the same revision available for retry');
  await db.exec('reset role');
  assert.equal((await db.query('select salon_name from public.profiles where id = $1', [ownerThree])).rows[0].salon_name, 'Available Salon');

  // A legacy website may already display a name different from its signup
  // claim. Reproduce the failed save while changing an unrelated field.
  await db.query(`update public.studioflow_accounts
    set draft = jsonb_set(draft, '{profile,businessName}', '"Taken Salon"')
    where user_id = $1`, [ownerThree]);
  await db.query(`insert into public.studioflow_websites (owner_id, slug, content)
    select user_id, 'existing-salon', draft from public.studioflow_accounts where user_id = $1`, [ownerThree]);
  await db.exec('set role authenticated');
  await assert.rejects(save('Taken Salon', 3), conflict('salon_name'));
  await db.exec('reset role');
  await db.exec(readFileSync('supabase/migrations/20261211173000_preserve_existing_workspace_name_claims.sql', 'utf8'));
  await insert(ownerTwo, 'Another Owner', 'Different Salon');
  await db.exec('set role authenticated');
  assert.equal((await save('Taken Salon', 3)).rows[0].result.revision, 4, 'an existing site can save with its own display name');
  await assert.rejects(save('Different Salon', 4), conflict('salon_name'));
  await assert.rejects(save('Taken Salon', 3), { code: 'P0001' }, 'stale saves still fail the revision check');
  await db.exec('reset role');
  assert.equal((await db.query('select salon_name from public.profiles where id = $1', [ownerThree])).rows[0].salon_name, 'Available Salon');
  assert.deepEqual((await db.query("select slug, content->'profile'->>'businessName' as name from public.studioflow_websites where owner_id = $1", [ownerThree])).rows[0],
    {slug:'existing-salon', name:'Taken Salon'}, 'the same storefront keeps its saved name and address');
  console.log('PASS: owner name claims normalize input, prevent duplicate inserts and updates, preserve legacy profiles, and expose availability only.');
} finally {
  await db.close();
}
