import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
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
    mobile text,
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
    ('${id(8)}','metadata-only@example.invalid','{"whatsapp_number":"+919876543219"}'),
    ('${id(9)}','conflicted@example.invalid','{"full_name":"New Customer","phone":"0091 98765 43210"}');
  insert into public.studioflow_android_profiles(customer_id,full_name,phone,whatsapp_number) values
    ('${id(1)}','First Customer','+919876543210','+919876543210'),
    ('${id(2)}','Second Customer','9876543210','+919876543210');
`);

const sql = name => readFileSync('supabase/migrations/'+name, 'utf8');
await db.exec(sql('20261214090000_unified_customer_auth_identity.sql'));
await db.exec(sql('20261214100000_customer_unified_identity.sql'));
await db.exec(sql('20261216120000_customer_profile_collision_recovery.sql'));
// Legacy duplicates must survive both migrations without identity merging.
await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id(1)]);
let result = (await db.query('select studioflow_android_private.profile() as profile')).rows[0].profile;
assert.equal(result.customer_id, id(1));
assert.equal(result.phone_identity_status, 'ambiguous');
// Contact collision on first hydration is quarantined, not assigned to another user.
await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id(9)]);
result = (await db.query('select studioflow_android_private.profile() as profile')).rows[0].profile;
assert.equal(result.customer_id, id(9));
assert.equal(result.phone, '');
assert.equal(result.phone_identity_status, 'ambiguous');
result = (await db.query('select studioflow_android_private.profile() as profile')).rows[0].profile;
assert.equal(result.phone_identity_status, 'ambiguous', 'retry remains usable');
await db.query('update auth.users set email=$1 where id=$2', ['changed@example.invalid',id(9)]);
result = (await db.query('select studioflow_android_private.profile() as profile')).rows[0].profile;
assert.equal(result.phone_identity_status, 'ambiguous', 'unrelated auth updates do not erase the quarantine');
assert.ok(result.phone_identity_conflict_count >= 1);
await db.query('update public.studioflow_android_profiles set full_name=$1 where customer_id=$2', ['Renamed Customer',id(1)]);
assert.equal((await db.query('select full_name from public.profiles where id=$1',[id(1)])).rows[0].full_name,'Renamed Customer');
assert.equal((await db.query("select studioflow_android_private.normalize_phone_e164('0091 98765 43210') as phone")).rows[0].phone,'+919876543210');
await db.query("select set_config('request.jwt.claim.sub','',false)");
await assert.rejects(db.query('select studioflow_android_private.profile()'), /Sign in required/);
console.log('PASS: full identity migration chain, legacy collision backfill, quarantined hydration, retry, name sync, normalization and anonymous denial.');
await db.close();
