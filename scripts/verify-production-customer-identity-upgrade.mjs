// Regression for Production run #359: replay an already-populated database
// with the actual predecessor triggers, not a clean feature-only schema.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const read=name=>readFileSync('supabase/migrations/'+name,'utf8');
const db = new PGlite();
const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
await db.exec(`
  create role service_role;
  create role anon;
  create role authenticated;
  create schema auth;
  create function auth.uid() returns uuid
    language sql stable
    as 'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
  create schema studioflow_android_private;
  create table auth.users (
    id uuid primary key,
    email text,
    phone text,
    phone_confirmed_at timestamptz,
    raw_user_meta_data jsonb not null default '{}'::jsonb
  );
  create table public.profiles (
    id uuid primary key,
    email text,
    full_name text,
    phone_number text,
    phone text,
    whatsapp text,
    whatsapp_number text,
    date_of_birth date,
    customer_avatar_path text,
    role text check(role is null or role in ('customer','owner')),
    updated_at timestamptz not null default now()
  );
  create table public.studioflow_android_profiles (
    customer_id uuid primary key,
    full_name text not null default '',
    phone text not null default '',
    whatsapp_number text,
    date_of_birth date,
    photo_path text,
    updated_at timestamptz not null default now()
  );
  insert into auth.users(id,email,raw_user_meta_data) values
    ('${id(1)}','first@example.invalid','{"full_name":"First Customer","role":"customer"}'),
    ('${id(2)}','second@example.invalid','{"full_name":"Second Customer","role":"customer"}'),
    ('${id(8)}','metadata-only@example.invalid','{"whatsapp_number":"+919876543219"}');
  insert into public.studioflow_android_profiles(customer_id,full_name,phone,whatsapp_number) values
    ('${id(1)}','First Customer','+919876543210','+919876543210'),
    ('${id(2)}','Second Customer','9876543210','+919876543210');
`);


try {
  await db.exec(read('20261214090000_unified_customer_auth_identity.sql'));
  await db.exec("alter table public.profiles add column mobile text");
  // Simulate an Auth metadata collision introduced after the historic inventory.
  await db.query("update auth.users set raw_user_meta_data=jsonb_build_object('whatsapp_number',$1::text) where id=$2", ['+919876543210',id(8)]);
  const before=(await db.query('select customer_id, phone, whatsapp_number from public.studioflow_android_profiles order by customer_id')).rows;
  const authBefore=(await db.query('select id,phone,phone_confirmed_at,raw_user_meta_data from auth.users order by id')).rows;
  const repair=read('20261218135529_customer_unified_identity.sql');
  await db.exec(repair);
  await db.exec(repair);
  const collisions=(await db.query("select customer_ids from studioflow_android_private.phone_identity_conflicts where phone_e164=$1",['+919876543210'])).rows;
  assert.deepEqual(collisions[0].customer_ids.sort(),[id(1),id(2),id(8)].sort(),'current collision inventory includes exact original owners only');
  assert.deepEqual((await db.query('select customer_id,phone,whatsapp_number from public.studioflow_android_profiles order by customer_id')).rows,before,'no customer contact is replaced or deleted');
  assert.deepEqual((await db.query('select id,phone,phone_confirmed_at,raw_user_meta_data from auth.users order by id')).rows,authBefore,'no auth user or verified identity changes');
  assert.equal((await db.query("select count(*)::int as n from public.studioflow_android_profiles where phone_identity_status='ambiguous' and verified_phone_e164 is null")).rows[0].n,2);
  // Before any later repair, the first migration must already reject new claims.
  await assert.rejects(db.query("insert into auth.users(id,email,raw_user_meta_data) values($1,'new@example.invalid',jsonb_build_object('role','customer','whatsapp_number',$2::text))",[id(9),'+919876543210']),error=>error.code==='23505');
  await assert.rejects(db.query("update auth.users set phone=$1,phone_confirmed_at=now() where id=$2",['+919876543210',id(1)]),error=>error.code==='23505');
  for(const file of [
    '20261218135542_allow_legacy_customer_contact_profile_hydration.sql',
    '20261218135543_harden_customer_phone_conflict_inventory.sql',
    '20261218135544_customer_dob_sync_only_changed_contacts.sql',
    '20261218135545_customer_profile_contact_conflict_recovery.sql',
    '20261218135546_reassert_customer_profile_guarded_read_and_split_contact_save.sql',
    '20261218135547_customer_profile_verified_phone_compat.sql',
    '20261218135548_global_phone_whatsapp_uniqueness.sql',
  ]) await db.exec(read(file));
  await assert.rejects(db.query("insert into auth.users(id,email,raw_user_meta_data) values($1,'new@example.invalid',jsonb_build_object('role','customer','whatsapp_number',$2::text))",[id(9),'+919876543210']),error=>error.code==='23505');
  await assert.rejects(db.query("update auth.users set phone=$1,phone_confirmed_at=now() where id=$2",['+919876543210',id(1)]),error=>error.code==='23505');
  assert.deepEqual((await db.query('select id,phone,phone_confirmed_at,raw_user_meta_data from auth.users order by id')).rows,authBefore,'new duplicate claim and verification roll back without changing identities');
  console.log('PASS: populated predecessor upgrade, repeat apply, exact collision inventory, legacy contact preservation, remaining identity migration chain and duplicate-claim rejection.');
  // Exercise the new forward-only migration against the real populated
  // predecessor guard chain, not only against an isolated replacement guard.
  const hydration=read('20261222100000_customer_profile_verified_hydration.sql');
  await db.exec(hydration);
  await db.exec(hydration);
  for (const customerId of [id(1),id(2)]) {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[customerId]);
    const {rows:[{profile}]}=await db.query('select studioflow_android_private.profile() as profile');
    assert.equal(profile.customer_id,customerId,'hydration must never select another customer');
    assert.equal(profile.phone_identity_status,'ambiguous');
    assert.ok(profile.phone_identity_conflict_count>0);
  }
  assert.deepEqual((await db.query('select customer_id,phone,whatsapp_number from public.studioflow_android_profiles order by customer_id')).rows,before,'hydration preserves existing legacy contacts');
  assert.deepEqual((await db.query('select id,phone,phone_confirmed_at,raw_user_meta_data from auth.users order by id')).rows,authBefore,'hydration never changes Auth ownership or verification');
  await db.query("select set_config('request.jwt.claim.sub','',false)");
  await assert.rejects(db.query('select studioflow_android_private.profile()'),{code:'42501'});
  assert.equal((await db.query("select has_function_privilege('anon','studioflow_android_private.own_customer_profile_result()','EXECUTE') as allowed")).rows[0].allowed,false);
  console.log('PASS: new hydration on populated predecessor guard chain, repeat apply, exact Auth UID, preserved contacts and denied anonymous profile.');

} finally { await db.close(); }
