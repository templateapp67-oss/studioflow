// Execute the Customer App contact-conflict recovery migration against a
// disposable PostgreSQL-compatible database. No hosted Supabase project is used.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const migration = readFileSync(
  'supabase/migrations/20261218135545_customer_profile_contact_conflict_recovery.sql',
  'utf8',
);
const db = new PGlite();

const setupSql = [
  'create role anon;',
  'create role authenticated;',
  'create role service_role;',
  'create schema auth;',
  'create schema studioflow_android_private;',
  "create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';",
  'grant usage on schema auth to anon, authenticated, service_role;',
  'grant execute on function auth.uid() to anon, authenticated, service_role;',
  'grant usage on schema studioflow_android_private to authenticated, service_role;',
  "create table auth.users (id uuid primary key, email text, phone text, phone_confirmed_at timestamptz, raw_user_meta_data jsonb not null default '{}'::jsonb);",
  'create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, email text, full_name text, phone text, phone_number text, whatsapp text, whatsapp_number text, mobile text, verified_phone_e164 text, customer_photo_path text, date_of_birth date, role text, updated_at timestamptz not null default now());',
  "create table public.studioflow_android_profiles (customer_id uuid primary key references auth.users(id) on delete cascade, full_name text not null default '', phone text not null default '', whatsapp_number text, verified_phone_e164 text, phone_identity_status text not null default 'unverified', phone_identity_conflict_count integer not null default 0, date_of_birth date, photo_path text, referral_code text not null default upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)), updated_at timestamptz not null default now());",
  'alter table public.studioflow_android_profiles enable row level security;',
  'create policy mobile_profiles_own on public.studioflow_android_profiles for select to authenticated using (customer_id = auth.uid());',
  'grant select on table public.studioflow_android_profiles to authenticated;',
  'create table studioflow_android_private.customer_phone_contact_claims (customer_id uuid not null references auth.users(id) on delete cascade, phone_e164 text not null, source text not null, created_at timestamptz not null default now(), primary key(customer_id, phone_e164, source));',
  'alter table studioflow_android_private.customer_phone_contact_claims enable row level security;',
  'revoke all on table studioflow_android_private.customer_phone_contact_claims from public, anon, authenticated;',
  'create table studioflow_android_private.contact_refresh_log (customer_id uuid primary key, refresh_count integer not null default 0);',
  "create function studioflow_android_private.normalize_phone_e164(p_phone text) returns text language sql immutable set search_path='' as $$ with normalized as (select btrim(coalesce(p_phone,'')) as raw, regexp_replace(coalesce(p_phone,''),'[^0-9]','','g') as digits) select case when left(raw,1)='+' and digits ~ '^91[6-9][0-9]{9}$' then '+'||digits when left(raw,1)='+' and left(digits,2)<>'91' and digits ~ '^[1-9][0-9]{7,14}$' then '+'||digits when length(digits)=10 and substring(digits,1,1) between '6' and '9' then '+91'||digits when length(digits)=11 and left(digits,1)='0' and substring(digits,2,1) between '6' and '9' then '+91'||substring(digits,2) when length(digits)=12 and left(digits,2)='91' and substring(digits,3,1) between '6' and '9' then '+'||digits when length(digits)=14 and left(digits,4)='0091' and substring(digits,5,1) between '6' and '9' then '+91'||substring(digits,5) else null end from normalized $$;",
  "create function studioflow_android_private.normalize_indian_phone(p_phone text) returns text language sql immutable set search_path='' as $$ select studioflow_android_private.normalize_phone_e164(p_phone) $$;",
  "create function studioflow_android_private.refresh_customer_phone_claims(p_customer_id uuid) returns void language plpgsql security definer set search_path='' as $$ begin insert into studioflow_android_private.contact_refresh_log(customer_id,refresh_count) values(p_customer_id,1) on conflict(customer_id) do update set refresh_count=studioflow_android_private.contact_refresh_log.refresh_count+1; delete from studioflow_android_private.customer_phone_contact_claims where customer_id=p_customer_id; insert into studioflow_android_private.customer_phone_contact_claims(customer_id,phone_e164,source) select p_customer_id,n.phone_e164,n.source from public.studioflow_android_profiles p cross join lateral (values (studioflow_android_private.normalize_phone_e164(p.phone),'phone'::text),(studioflow_android_private.normalize_phone_e164(p.whatsapp_number),'whatsapp'::text),(studioflow_android_private.normalize_phone_e164(p.verified_phone_e164),'verified_auth'::text)) n(phone_e164,source) where p.customer_id=p_customer_id and n.phone_e164 is not null on conflict do nothing; update public.studioflow_android_profiles p set phone_identity_conflict_count=coalesce((select max(x.account_count-1) from (select count(distinct c.customer_id)::integer account_count from studioflow_android_private.customer_phone_contact_claims c where c.phone_e164 in (select own.phone_e164 from studioflow_android_private.customer_phone_contact_claims own where own.customer_id=p.customer_id) group by c.phone_e164) x),0), phone_identity_status=case when p.verified_phone_e164 is not null then 'verified' when exists(select 1 from studioflow_android_private.customer_phone_contact_claims a join studioflow_android_private.customer_phone_contact_claims b on b.phone_e164=a.phone_e164 and b.customer_id<>a.customer_id where a.customer_id=p.customer_id) then 'ambiguous' else 'unverified' end; end $$;",
  "create function studioflow_android_private.sync_customer_identity(p_customer_id uuid) returns void language plpgsql security definer set search_path='' as $$ begin perform studioflow_android_private.refresh_customer_phone_claims(p_customer_id); end $$;",
  "create function studioflow_android_private.sync_customer_profile_trigger() returns trigger language plpgsql security definer set search_path='' as $$ begin perform studioflow_android_private.sync_customer_identity(new.customer_id); return new; end $$;",
  "create function studioflow_android_private.test_customer_contact_guard() returns trigger language plpgsql security definer set search_path='' as $$ begin if new.phone is distinct from old.phone and exists(select 1 from public.studioflow_android_profiles other where other.customer_id<>new.customer_id and (studioflow_android_private.normalize_phone_e164(other.phone)=studioflow_android_private.normalize_phone_e164(new.phone) or studioflow_android_private.normalize_phone_e164(other.whatsapp_number)=studioflow_android_private.normalize_phone_e164(new.phone))) then raise exception 'This phone number is already associated with another account contact' using errcode='23505'; end if; if new.whatsapp_number is distinct from old.whatsapp_number and exists(select 1 from public.studioflow_android_profiles other where other.customer_id<>new.customer_id and (studioflow_android_private.normalize_phone_e164(other.phone)=studioflow_android_private.normalize_phone_e164(new.whatsapp_number) or studioflow_android_private.normalize_phone_e164(other.whatsapp_number)=studioflow_android_private.normalize_phone_e164(new.whatsapp_number))) then raise exception 'This WhatsApp number is already associated with another account contact' using errcode='23505'; end if; return new; end $$;",
  'create trigger test_customer_contact_guard before update of phone, whatsapp_number on public.studioflow_android_profiles for each row execute function studioflow_android_private.test_customer_contact_guard();',
  'create trigger studioflow_customer_profile_identity_insert after insert on public.studioflow_android_profiles for each row execute function studioflow_android_private.sync_customer_profile_trigger();',
  'create trigger studioflow_customer_profile_identity_update after update of full_name, phone, whatsapp_number, photo_path, date_of_birth on public.studioflow_android_profiles for each row execute function studioflow_android_private.sync_customer_profile_trigger();',
].join('\n');

await db.exec(setupSql);
const userA = 'b1000000-0000-4000-8000-000000000001';
const userB = 'b1000000-0000-4000-8000-000000000002';

await db.query(
  'insert into auth.users(id,email) values ($1,$2),($3,$4)',
  [userA, 'a@example.test', userB, 'b@example.test'],
);
await db.query(
  'insert into public.studioflow_android_profiles(customer_id,full_name,phone,whatsapp_number) values ($1,$2,$3,$4),($5,$6,$7,$8)',
  [userA, 'Customer A', '9876543210', '+919876543210', userB, 'Customer B', '9876543211', '+919876543210'],
);

await db.exec(migration);
await db.exec(migration); // The additive migration must be idempotent.

const normalized = (await db.query(
  "select " +
  "studioflow_android_private.normalize_phone_e164('9876543210') as e164_national, " +
  "studioflow_android_private.normalize_indian_phone('9876543210') as indian_national, " +
  "studioflow_android_private.normalize_phone_e164('09876543210') as e164_trunk_zero, " +
  "studioflow_android_private.normalize_indian_phone('09876543210') as indian_trunk_zero, " +
  "studioflow_android_private.normalize_phone_e164('+91 98765 43210') as e164_plus_country, " +
  "studioflow_android_private.normalize_indian_phone('+91 98765 43210') as indian_plus_country, " +
  "studioflow_android_private.normalize_phone_e164('91 98765 43210') as e164_country_prefix, " +
  "studioflow_android_private.normalize_indian_phone('91 98765 43210') as indian_country_prefix, " +
  "studioflow_android_private.normalize_phone_e164('0091 98765 43210') as e164_dial_prefix, " +
  "studioflow_android_private.normalize_indian_phone('0091 98765 43210') as indian_dial_prefix, " +
  "studioflow_android_private.normalize_phone_e164('12345') as invalid",
)).rows[0];
assert.deepEqual(normalized, {
  e164_national: '+919876543210', indian_national: '+919876543210',
  e164_trunk_zero: '+919876543210', indian_trunk_zero: '+919876543210',
  e164_plus_country: '+919876543210', indian_plus_country: '+919876543210',
  e164_country_prefix: '+919876543210', indian_country_prefix: '+919876543210',
  e164_dial_prefix: '+919876543210', indian_dial_prefix: '+919876543210',
  invalid: null,
}, 'Auth/contact E.164 normalization and India contact claims must agree for all supported Indian spellings');

const contacts = (await db.query(
  'select customer_id, phone, whatsapp_number, phone_identity_status, phone_identity_conflict_count from public.studioflow_android_profiles order by customer_id',
)).rows;
assert.equal(contacts[0].phone_identity_conflict_count, 1, 'a legacy contact shared by distinct Auth IDs is ambiguous, not merged');
assert.equal(contacts[1].phone_identity_conflict_count, 1, 'both accounts retain independent ambiguous status');

const initialRefreshes = (await db.query(
  'select customer_id, refresh_count from studioflow_android_private.contact_refresh_log order by customer_id',
)).rows;
const refreshesBeforeA = initialRefreshes.find(x => x.customer_id === userA).refresh_count;

await db.query("select set_config('request.jwt.claim.sub',$1,false)", [userA]);
await db.exec('set role anon');
await assert.rejects(db.query('select * from studioflow_android_private.contact_refresh_log'), { code: '42501' });
await assert.rejects(db.query('select * from studioflow_android_private.customer_phone_contact_claims'), { code: '42501' });
await db.exec('reset role');
await db.exec('set role authenticated');
await assert.rejects(db.query('select * from studioflow_android_private.contact_refresh_log'), { code: '42501' });
await assert.rejects(db.query('select * from studioflow_android_private.customer_phone_contact_claims'), { code: '42501' });
const visibleOwnRows = (await db.query(
  'select customer_id from public.studioflow_android_profiles order by customer_id',
)).rows;
assert.deepEqual(visibleOwnRows, [{ customer_id: userA }],
  'mobile_profiles_own must expose only the current authenticated UID');
const rpcPrivileges = (await db.query(
  "select has_function_privilege('authenticated','public.studioflow_customer_update_non_contact_details(text,date)','EXECUTE') as auth_non_contact, " +
  "has_function_privilege('anon','public.studioflow_customer_update_non_contact_details(text,date)','EXECUTE') as anon_non_contact, " +
  "has_function_privilege('authenticated','public.studioflow_customer_update_contact_details(text,text)','EXECUTE') as auth_contact, " +
  "has_function_privilege('anon','public.studioflow_customer_update_contact_details(text,text)','EXECUTE') as anon_contact",
)).rows[0];
assert.deepEqual(rpcPrivileges, {
  auth_non_contact: true,
  anon_non_contact: false,
  auth_contact: true,
  anon_contact: false,
}, 'the two new profile RPCs must be authenticated-only');

await db.query(
  'select public.studioflow_customer_update_non_contact_details($1,$2)',
  ['Customer A Updated', '1991-03-04'],
);
const afterNonContact = (await db.query(
  'select full_name, date_of_birth::text as date_of_birth, phone, whatsapp_number from public.studioflow_android_profiles where customer_id=$1',
  [userA],
)).rows[0];
assert.deepEqual(afterNonContact, {
  full_name: 'Customer A Updated',
  date_of_birth: '1991-03-04',
  phone: '9876543210',
  whatsapp_number: '+919876543210',
}, 'name/DOB updates remain available while a legacy contact is ambiguous');

// Inspect test-only instrumentation as the fixture owner. Do not grant client access.
await db.exec('reset role');
const refreshesAfterNonContact = (await db.query(
  'select refresh_count from studioflow_android_private.contact_refresh_log where customer_id=$1',
  [userA],
)).rows[0].refresh_count;
assert.equal(refreshesAfterNonContact, refreshesBeforeA, 'name/DOB-only updates must not re-run contact claim synchronization');

await db.exec('set role authenticated');
// Equivalent contact spellings must be accepted without changing the stored
// representation or firing the duplicate guard.
await db.query(
  'select public.studioflow_customer_update_contact_details($1,$2)',
  ['0091 98765 43210', '+91 98765 43210'],
);
const afterEquivalent = (await db.query(
  'select phone, whatsapp_number from public.studioflow_android_profiles where customer_id=$1',
  [userA],
)).rows[0];
assert.deepEqual(afterEquivalent, {
  phone: '9876543210',
  whatsapp_number: '+919876543210',
}, 'formatting-only phone/WhatsApp edits retain the existing contact values');

await assert.rejects(
  db.query('select public.studioflow_customer_update_contact_details($1,$2)', [
    '9876543211', '+919876543210',
  ]),
  error => error.code === '23505',
  'a genuinely new contact claim owned by another Auth UID remains blocked',
);
const afterRejected = (await db.query(
  'select full_name, date_of_birth::text as date_of_birth, phone, whatsapp_number from public.studioflow_android_profiles where customer_id=$1',
  [userA],
)).rows[0];
assert.deepEqual(afterRejected, {
  full_name: 'Customer A Updated',
  date_of_birth: '1991-03-04',
  phone: '9876543210',
  whatsapp_number: '+919876543210',
}, 'a rejected contact claim cannot roll back the independently saved name/DOB or move the contact');
await db.exec('reset role');
assert.equal((await db.query('select count(*)::int as count from auth.users')).rows[0].count, 2,
  'ambiguous contacts never create or merge Auth identities');
await db.query("select set_config('request.jwt.claim.sub','',false)");
await db.close();
console.log('PASS: exact customer contact recovery migration, idempotency, Indian normalization, profile-only save, formatting no-ops, strict cross-UID guard and no account merge.');
