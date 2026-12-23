import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { PGlite } from '@electric-sql/pglite';

const read = (path) => readFileSync(path, 'utf8');
const migration = read('supabase/migrations/20261218135529_customer_unified_identity.sql');

const phoneGuardStart = migration.indexOf('reject_duplicate_customer_signup_phone()');
const phoneGuardLock = migration.indexOf('pg_advisory_xact_lock(hashtextextended(normalized_phone, 94127))', phoneGuardStart);
const phoneGuardLookup = migration.indexOf('where claims.phone_e164 = normalized_phone', phoneGuardStart);
assert.ok(phoneGuardStart >= 0 && phoneGuardLock > phoneGuardStart && phoneGuardLookup > phoneGuardLock,
  'customer phone signup claims must be serialized before duplicate-contact lookups');
// Exercise the exact migration against a disposable PostgreSQL-compatible
// database. The test covers profile backfill, duplicate-contact quarantine,
// verified phone linking, cross-table sync and uniqueness of verified phones.
const db = new PGlite();
await db.exec(`
  create role anon;
  create role authenticated;
  create schema auth;
  create schema studioflow_android_private;
  create table auth.users (
    id uuid primary key,
    email text,
    phone text unique,
    phone_confirmed_at timestamptz,
    raw_user_meta_data jsonb not null default '{}'::jsonb
  );
  create table public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    email text,
    full_name text,
    phone_number text,
    phone text,
    whatsapp text,
    whatsapp_number text,
    mobile text,
    customer_photo_path text,
    verified_phone_e164 text,
    role text check (role is null or role in ('customer', 'owner')),
    updated_at timestamptz not null default now()
  );
  create table public.studioflow_android_profiles (
    customer_id uuid primary key references auth.users(id) on delete cascade,
    full_name text not null default '',
    phone text not null default '',
    whatsapp_number text,
    photo_path text,
    date_of_birth date,
    updated_at timestamptz not null default now()
  );
`);
const customerA = '10000000-0000-4000-8000-000000000001';
const customerB = '10000000-0000-4000-8000-000000000002';
const customerC = '10000000-0000-4000-8000-000000000003';
const legacyUnknown = '10000000-0000-4000-8000-000000000009';
await db.query(
  'insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3::jsonb),($4,$5,$6::jsonb)',
  [customerA, 'First.Customer@Example.invalid', JSON.stringify({ role: 'customer', full_name: 'First Customer' }),
   customerB, 'second.customer@example.invalid', JSON.stringify({ role: 'customer', full_name: 'Second Customer' })],
);
const verifiedOwner = '10000000-0000-4000-8000-000000000007';
await db.query(
  'insert into auth.users(id,email,phone,phone_confirmed_at,raw_user_meta_data) values ($1,$2,$3,now(),$4::jsonb)',
  [verifiedOwner, 'verified.owner@example.invalid', '+918888888888', JSON.stringify({ role: 'owner' })],
);
await db.query(
  'insert into public.profiles(id,email,phone,role) values ($1,$2,$3,$4)',
  [verifiedOwner, 'verified.owner@example.invalid', '+917777777777', 'owner'],
);
await db.query('insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3::jsonb)',
  [legacyUnknown, 'legacy.unknown@example.invalid', JSON.stringify({})]);
await db.query('insert into public.studioflow_android_profiles(customer_id,full_name,phone) values ($1,$2,$3)',
  [legacyUnknown, 'Legacy Unknown Role', '']);
await db.query(
  'insert into public.studioflow_android_profiles(customer_id,full_name,phone,whatsapp_number,date_of_birth) values ($1,$2,$3,$4,$5),($6,$7,$8,$9,$10)',
  [customerA, 'First Customer', '9876543210', '+919876543210', '1990-02-10',
   customerB, 'Second Customer', '+91 98765 43210', '9876543210', '1992-03-11'],
);

// Seed existing customer rows before the migration so its explicit backfill
// loop is tested independently of the post-migration insert triggers.
await db.exec(migration);

const shared = (id) => db.query('select *, date_of_birth::text as date_of_birth_text from public.profiles where id=$1', [id]);
const customer = (id) => db.query('select * from public.studioflow_android_profiles where customer_id=$1', [id]);
assert.equal((await shared(customerA)).rows.length, 1, 'customer insert creates the matching shared profile');
assert.equal((await shared(customerB)).rows.length, 1, 'second customer insert creates the matching shared profile');
assert.equal((await shared(legacyUnknown)).rows[0].role, null, 'legacy accounts without a stored role remain unknown after backfill');
// Both shared rows above were absent before migration and created by the backfill loop.
assert.equal((await shared(customerA)).rows[0].email, 'first.customer@example.invalid', 'shared email is trimmed/lowercased');
assert.equal((await shared(customerA)).rows[0].date_of_birth_text, '1990-02-10', 'date of birth is mirrored to the shared profile');
assert.equal((await customer(customerA)).rows[0].phone_identity_status, 'ambiguous', 'duplicate legacy contact numbers are quarantined');
assert.equal((await customer(customerB)).rows[0].phone_identity_status, 'ambiguous', 'all accounts in a collision are quarantined');
assert.equal((await customer(customerA)).rows[0].phone_identity_conflict_count, 1, 'collision count records the other matching account');

// A user signed into another Auth account cannot link a number that is already
// saved on either another customer profile or the main platform profile.
await assert.rejects(
  db.query('update auth.users set phone=$1, phone_confirmed_at=now() where id=$2', ['+919876543210', legacyUnknown]),
  (error) => error.code === '23505',
  'legacy customer contact collisions prevent phone linking to the wrong account',
);
await assert.rejects(
  db.query('update auth.users set phone=$1, phone_confirmed_at=now() where id=$2', ['+917777777777', legacyUnknown]),
  (error) => error.code === '23505',
  'main platform profile contacts prevent phone linking to the wrong account',
);

// Verification on the Auth user links the phone to that exact Auth ID. It does
// not merge the other customer that had the same unverified legacy contact.
await db.query(
  'update auth.users set phone=$1, phone_confirmed_at=now() where id=$2',
  ['+919999999999', customerA],
);
assert.equal((await customer(customerA)).rows[0].verified_phone_e164, '+919999999999');
assert.equal((await customer(customerA)).rows[0].phone_identity_status, 'verified');
assert.equal((await customer(customerB)).rows[0].phone_identity_status, 'ambiguous');
assert.equal((await shared(customerA)).rows[0].verified_phone_e164, '+919999999999');
assert.equal((await shared(customerA)).rows[0].phone_number, '+919999999999', 'verified Auth phone is mirrored to the shared profile');

// Profile and Auth updates propagate without changing customer IDs.
await db.query(
  'update public.studioflow_android_profiles set full_name=$1, photo_path=$2, date_of_birth=$3 where customer_id=$4',
  ['Updated First Customer', customerA + '/photos/avatar.jpg', '1991-02-10', customerA],
);
assert.equal((await shared(customerA)).rows[0].full_name, 'Updated First Customer');
assert.equal((await shared(customerA)).rows[0].customer_photo_path, customerA + '/photos/avatar.jpg');
assert.equal((await shared(customerA)).rows[0].date_of_birth_text, '1991-02-10', 'edited date of birth is synchronized');
await db.query('update public.studioflow_android_profiles set photo_path=null where customer_id=$1', [customerA]);
assert.equal((await shared(customerA)).rows[0].customer_photo_path, customerA + '/photos/avatar.jpg', 'a missing legacy customer photo pointer never clears the shared avatar path');
await db.query('update auth.users set email=$1 where id=$2', ['UPDATED@EXAMPLE.INVALID', customerA]);
assert.equal((await shared(customerA)).rows[0].email, 'updated@example.invalid');

// Even if a caller tries to write around the Auth flow, two customer profiles
// cannot claim the same verified phone.
await assert.rejects(
  db.query('update public.studioflow_android_profiles set verified_phone_e164=$1 where customer_id=$2', ['+919999999999', customerB]),
  (error) => error.code === '23505',
  'verified phone identity is unique across customer profiles',
);
assert.equal(
  (await db.query("select studioflow_android_private.normalize_indian_phone('0091 98765 43210') as value")).rows[0].value,
  '+919876543210',
);
assert.equal(
  (await db.query("select studioflow_android_private.normalize_indian_phone('+91 98765 43210') as value")).rows[0].value,
  '+919876543210',
);
assert.equal(
  (await db.query("select studioflow_android_private.normalize_indian_phone('9876543210') as value")).rows[0].value,
  '+919876543210',
);
assert.equal(
  (await db.query("select studioflow_android_private.normalize_indian_phone('12345') as value")).rows[0].value,
  null,
);
await db.exec(migration);
assert.equal((await shared(customerA)).rows[0].full_name, 'Updated First Customer', 'migration is safe to re-run without losing profile edits');
assert.equal((await customer(customerA)).rows[0].verified_phone_e164, '+919999999999', 'migration re-run preserves Auth-verified phone identity');

// A customer profile created after the migration must use the insert triggers.
await db.query(
  'insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3::jsonb)',
  [customerC, 'third.customer@example.invalid', JSON.stringify({ full_name: 'Third Customer', role: 'customer' })],
);
await db.query(
  'insert into public.studioflow_android_profiles(customer_id,full_name,phone,whatsapp_number) values ($1,$2,$3,$4)',
  [customerC, 'Third Customer', '9876543211', '+919876543211'],
);
assert.equal((await shared(customerC)).rows[0].email, 'third.customer@example.invalid');
assert.equal((await shared(customerC)).rows[0].full_name, 'Third Customer');
assert.equal((await customer(customerC)).rows[0].phone_identity_status, 'unverified');

// Reusing a customer contact on a different email must not create another
// Auth identity; a previously unused verified-format phone remains eligible.
const duplicateSignup = await db.query(
  'insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3::jsonb)',
  ['10000000-0000-4000-8000-000000000004', 'duplicate.phone@example.invalid',
   JSON.stringify({ role: 'customer', whatsapp_number: '+91 98765 43211' })],
).then(() => null, error => error);
assert.equal(duplicateSignup?.code, '23505', 'duplicate legacy contact cannot create a second customer Auth account');
assert.match(duplicateSignup?.message || '', /already associated with an existing customer account/);
const verifiedPhoneDuplicateSignup = await db.query(
  'insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3::jsonb)',
  ['10000000-0000-4000-8000-000000000006', 'verified.phone.duplicate@example.invalid',
   JSON.stringify({ role: 'customer', whatsapp_number: '+919999999999' })],
).then(() => null, error => error);
assert.equal(verifiedPhoneDuplicateSignup?.code, '23505', 'a phone verified on another Auth identity cannot be reused by a new customer signup');
const platformPhoneDuplicateSignup = await db.query(
  'insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3::jsonb)',
  ['10000000-0000-4000-8000-000000000008', 'platform.phone.duplicate@example.invalid',
   JSON.stringify({ role: 'customer', whatsapp_number: '+918888888888' })],
).then(() => null, error => error);
assert.equal(platformPhoneDuplicateSignup?.code, '23505', 'a phone verified on a platform Auth account without a customer profile also blocks duplicate customer signup');
const sharedProfileContactDuplicateSignup = await db.query(
  'insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3::jsonb)',
  ['10000000-0000-4000-8000-000000000010', 'shared.profile.duplicate@example.invalid',
   JSON.stringify({ role: 'customer', whatsapp_number: '+917777777777' })],
).then(() => null, error => error);
assert.equal(sharedProfileContactDuplicateSignup?.code, '23505', 'an existing main-platform profile contact blocks a second customer signup without selecting or merging accounts');
await db.query(
  'insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3::jsonb)',
  ['10000000-0000-4000-8000-000000000005', 'fresh.phone@example.invalid',
   JSON.stringify({ role: 'customer', whatsapp_number: '+919876543212' })],
);
await db.query(
  'insert into public.studioflow_android_profiles(customer_id,full_name,phone,whatsapp_number) values ($1,$2,$3,$4)',
  ['10000000-0000-4000-8000-000000000005', 'Fresh Customer', '9876543212', '+919876543212'],
);
assert.equal((await shared('10000000-0000-4000-8000-000000000005')).rows[0].email, 'fresh.phone@example.invalid');
await db.exec(migration);
assert.equal((await shared(customerA)).rows[0].full_name, 'Updated First Customer', 're-applying the migration preserves saved profile data');
await db.close();
console.log('PASS: existing-profile backfill, post-migration insert triggers, ambiguous-contact quarantine, verified phone uniqueness, shared profile/email/avatar/DOB synchronization, migration idempotency and Indian E.164 normalization.');

// Exercise the client identifier normalizer independently of browser/Auth APIs.
const temp = mkdtempSync(join(tmpdir(), 'customer-identity-'));
try {
  const built = await build({
    entryPoints: ['src/lib/customerIdentity.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
  });
  const modulePath = join(temp, 'customerIdentity.mjs');
  writeFileSync(modulePath, built.outputFiles[0].text);
  const identity = await import(pathToFileURL(modulePath).href);
  assert.deepEqual(identity.normalizeCustomerLoginIdentifier('  CUSTOMER@Example.COM '), {
    kind: 'email', value: 'customer@example.com',
  });
  for (const number of ['9876543210', '+91 98765 43210', '919876543210', '0091 98765 43210']) {
    assert.deepEqual(identity.normalizeCustomerLoginIdentifier(number), {
      kind: 'phone', value: '+919876543210',
    });
  }
  assert.throws(() => identity.normalizeCustomerLoginIdentifier('12345'), /valid 10-digit Indian mobile/);
  assert.throws(() => identity.normalizeCustomerLoginIdentifier('not-a-phone9876543210'), /standard separators/);
  assert.throws(() => identity.normalizeCustomerLoginIdentifier('not-an-email@'), /valid email/);
} finally {
  rmSync(temp, { recursive: true, force: true });
}

// Existing-account OTP must reuse the shared session and never create a user.
// The dedicated phone form starts in sign-in mode and requires an explicit signup choice.
const signIn = read('src/components/customer/EmailSignIn.tsx');
assert.match(signIn, /supabase\.auth\.getSession\(\)/);
assert.match(signIn, /email:\s*normalized\.value,[\s\S]*?shouldCreateUser:\s*false/);
assert.match(signIn, /phone:\s*normalized\.value,[\s\S]*?shouldCreateUser:\s*false/);
assert.match(signIn, /type:\s*'sms'/);
assert.doesNotMatch(signIn, /supabase\.auth\.signUp\(/);
assert.match(signIn, /\[phoneSignup,\s*setPhoneSignup\]\s*=\s*useState\(false\)/);
assert.match(signIn, /setPhoneSignup\(true\)[^<]*>Create account with phone/);
assert.match(signIn, /sendPhoneCode\(phoneSignup\)/);
assert.match(signIn, /if \(await reuseCurrentSession\(\)\) return;[\s\S]*?shouldCreateUser:\s*createUser/);
const profile = read('src/components/customer/Profile.tsx');
assert.match(profile, /<CustomerPhoneIdentityVerification\b/);
const phoneIdentity = read('src/components/customer/PhoneIdentityVerification.tsx');
assert.match(phoneIdentity, /supabase\.auth\.updateUser\(\{\s*phone:\s*normalized\s*\}\)/);
assert.match(phoneIdentity, /type:\s*'phone_change'/);
assert.match(phoneIdentity, /Sign in to the account that owns it; do not create another account/);
const customerRoute = read('src/components/CustomerAppRoute.tsx');
assert.match(customerRoute, /if \(mfa\) return <AuthMfaChallenge[^>]* customerMode/);
const authPage = read('src/components/AuthPage.tsx');
assert.match(authPage, /customer_phone_already_associated/);
assert.match(authPage, /No second account was created/);
console.log('PASS: email/phone sign-in, no accidental phone signup, session-first OTP guard, verified phone linking and Customer App MFA route coverage.');

// Reproduce the populated-production owner-name collision before releasing migrations.
await import('./verify-owner-name-customer-hydration.mjs');
