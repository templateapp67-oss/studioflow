import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { build } from 'esbuild';

const phoneBundle = await build({
  entryPoints: ['src/lib/customerPhoneIdentity.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const phoneModule = await import(`data:text/javascript;base64,${Buffer.from(phoneBundle.outputFiles[0].text).toString('base64')}`);
const { normalizeCustomerPhone, isCanonicalCustomerPhone } = phoneModule;
const profileErrorsBundle = await build({
  entryPoints: ['src/lib/customerProfileErrors.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const profileErrorsModule = await import(`data:text/javascript;base64,${Buffer.from(profileErrorsBundle.outputFiles[0].text).toString('base64')}`);
const { CUSTOMER_PROFILE_CONTACT_CONFLICT_MESSAGE, isCustomerProfileContactConflict } = profileErrorsModule;

assert.equal(isCustomerProfileContactConflict({ code: '23505', message: CUSTOMER_PROFILE_CONTACT_CONFLICT_MESSAGE }), true,
  'only the exact legacy phone/WhatsApp 23505 may enter partial-profile recovery');
assert.equal(isCustomerProfileContactConflict({ code: '23505', message: `${CUSTOMER_PROFILE_CONTACT_CONFLICT_MESSAGE} detail` }), false,
  'a different unique violation message must remain fatal');
assert.equal(isCustomerProfileContactConflict({ code: '23503', message: CUSTOMER_PROFILE_CONTACT_CONFLICT_MESSAGE }), false,
  'the exact text under another SQLSTATE must remain fatal');
assert.equal(isCustomerProfileContactConflict(new Error(CUSTOMER_PROFILE_CONTACT_CONFLICT_MESSAGE)), false,
  'an untyped error carrying similar text must remain fatal');

const migrationPath = 'supabase/migrations/20261214090000_unified_customer_auth_identity.sql';
const migration = readFileSync(migrationPath, 'utf8');
const profileConflictProjectionMigration = readFileSync('supabase/migrations/20261217120000_customer_profile_conflict_count_projection.sql', 'utf8');
const hook = readFileSync('src/components/customer/useCustomerProfile.ts', 'utf8');
const customerProfileErrors = readFileSync('src/lib/customerProfileErrors.ts', 'utf8');
const profilePage = readFileSync('src/components/customer/Profile.tsx', 'utf8');
const bookingDeepLink = readFileSync('src/lib/bookingDeepLink.ts', 'utf8');
// Test the executable retimestamped source, not its archived pre-hotfix filename.
const legacyHydrationMigration = readFileSync('supabase/migrations/20261218135542_allow_legacy_customer_contact_profile_hydration.sql', 'utf8');
const dobContactSyncMigration = readFileSync('supabase/migrations/20261218135544_customer_dob_sync_only_changed_contacts.sql', 'utf8');
const contactRecoveryMigration = readFileSync('supabase/migrations/20261218135545_customer_profile_contact_conflict_recovery.sql', 'utf8');
const emailSignIn = readFileSync('src/components/customer/EmailSignIn.tsx', 'utf8');
const phoneLink = readFileSync('src/components/customer/PhoneIdentityVerification.tsx', 'utf8');
const emailLink = readFileSync('src/components/customer/EmailIdentityVerification.tsx', 'utf8');
const profile = readFileSync('src/components/customer/Profile.tsx', 'utf8');
const route = readFileSync('src/components/CustomerAppRoute.tsx', 'utf8');
const customerApp = readFileSync('src/components/CustomerApp.tsx', 'utf8');

// Phone normalization: Indian national forms become one E.164 key; explicitly
// international values must already include +country-code.
assert.equal(normalizeCustomerPhone('9876543210'), '+919876543210');
assert.equal(normalizeCustomerPhone('+91 98765 43210'), '+919876543210');
assert.equal(normalizeCustomerPhone('919876543210'), '+919876543210');
assert.equal(normalizeCustomerPhone('09876543210'), '+919876543210');
assert.equal(normalizeCustomerPhone('00919876543210'), '+919876543210');
assert.equal(normalizeCustomerPhone('0091 98765 43210'), '+919876543210');
assert.equal(normalizeCustomerPhone('+14155552671'), '+14155552671');
assert.equal(normalizeCustomerPhone('+91 09876 543210'), null);
for (const value of ['', '1234567890', '987654321', '+9109876543210']) {
  assert.equal(normalizeCustomerPhone(value), null, `invalid phone must be rejected: ${value}`);
}
assert.equal(isCanonicalCustomerPhone('+919876543210'), true);
assert.equal(isCanonicalCustomerPhone('9876543210'), false);

// Static wiring: phone login never creates users; only the explicit phone
// registration action may request creation. New phone identities are verified
// through Supabase OTP and existing sessions close the auth dialog.
assert.match(emailSignIn, /shouldCreateUser:\s*false/, 'ordinary phone OTP is sign-in only');
assert.match(emailSignIn, /shouldCreateUser:\s*createUser/, 'account creation is an explicit action');
assert.match(emailSignIn, /verifyOtp\(\{\s*phone:\s*phoneRecipient,[\s\S]*type:\s*'sms'/, 'phone sign-in verifies the SMS OTP');
assert.match(emailSignIn, /reuseCurrentSession/, 'customer auth reuses an existing active session');
assert.match(emailSignIn, /onAuthenticated\?\.\(\)/, 'successful verification closes the modal');
assert.match(phoneLink, /updateUser\(\{\s*phone:\s*normalized\s*\}\)/, 'existing accounts link phones using an authenticated phone change');
assert.match(phoneLink, /type:\s*'phone_change'/, 'phone linking uses the phone-change OTP type');
assert.match(emailLink, /updateUser\([\s\S]*email:\s*normalized/, 'email linking updates the authenticated account rather than signing up');
assert.match(emailLink, /emailRedirectTo:/, 'email linking returns to the Customer App after secure confirmation');
assert.match(emailLink, /verifyConfirmation|checkConfirmation/, 'email linking provides a confirmation status check');
assert.match(profile, /CustomerPhoneIdentityVerification/, 'profile editor exposes verified phone linking');
assert.match(profile, /CustomerEmailIdentityVerification/, 'profile editor exposes verified email linking');
assert.match(route, /AuthMfaChallenge/, 'Customer App renders the shared MFA challenge');
assert.match(customerApp, /onAuthenticated=\{close\}/, 'customer auth closes after the shared session is established');
assert.match(migration, /phone_identity_conflicts/, 'legacy duplicate phone contacts are explicitly inventoried');
assert.match(migration, /guard_verified_phone_identity/, 'new/changed verified phones are guarded against another account contact');
assert.match(migration, /new\.phone := v_phone/, 'Auth phone identities are stored in canonical E.164 form before the existing unique index is checked');
assert.equal((migration.match(/pg_advisory_xact_lock\(hashtextextended\([^,]+, 20261214\)\)/g)||[]).length >= 2, true, 'Auth and customer profile phone claims share the same transaction lock namespace');
assert.match(migration, /guard_customer_contact_identity/, 'email-based customer signup contacts are guarded against duplicate identities');
assert.match(migration, /guard_shared_profile_contact_identity/, 'direct main-profile phone edits are guarded even before customer-profile hydration');
assert.match(migration, /raw_user_meta_data->>\x27whatsapp_number\x27/, 'legacy Auth metadata contacts are included in the identity guard');
assert.match(migration, /sync_customer_profile_to_shared/, 'customer profile changes synchronize into shared profiles');
assert.match(migration, /sync_shared_profile_to_customer/, 'shared profile changes synchronize into customer profiles');
assert.match(migration, /sync_auth_user_to_shared_profile/, 'Auth email and verified phone changes synchronize into shared profiles');
assert.match(migration, /insert into public\.profiles/i, 'missing shared profile rows are reconciled');
assert.match(hook, /isCustomerProfileContactConflict\(e\)/, 'profile hook classifies only the exact contact-conflict error');
assert.match(hook, /contactConflict\?:boolean/, 'profile state carries a dedicated partial-profile flag');
assert.match(customerProfileErrors, /candidate\.code === '23505'/, 'contact-conflict classification requires SQLSTATE 23505');
assert.match(customerApp, /if\(session&&account\.loaded&&account\.failed&&tab!=='bookings'&&!account\.contactConflict\)/, 'only non-contact profile failures outside My Bookings keep the app-wide blocker');
assert.match(customerApp, /needsGoogleProfileCompletion&&tab!=='bookings'/, 'profile-completion prompts do not block booking access');
assert.match(customerApp, /data-profile-contact-conflict="true"/, 'the recoverable conflict is shown as a non-blocking app notice');
assert.match(customerApp, /Retry profile[\s\S]*?My Bookings[\s\S]*?Sign out/, 'partial-profile recovery offers retry, bookings, and sign-out');
assert.match(customerApp, /error=\{bookingError\}/, 'unrelated favorites/rewards errors do not block booking deep-link resolution');
assert.match(customerApp, /\.eq\('customer_id',uid\)/, 'booking reads remain scoped to the authenticated customer');
assert.match(bookingDeepLink, /resolveOwnedBooking/, 'booking deep links resolve only against already-authorized bookings');
assert.match(profilePage, /phone_identity_conflict_count/, 'the profile warning consumes the caller-only conflict-count projection');
assert.match(profileConflictProjectionMigration, /phone_identity_conflict_count/);
assert.match(profileConflictProjectionMigration, /count\(distinct linked\.customer_id\)/);
assert.match(profileConflictProjectionMigration, /normalize_phone_e164\(p\.phone\)/);
assert.doesNotMatch(profileConflictProjectionMigration, /ziya/i, 'the Ziya loyalty migration is not part of this change');
const releasePending = JSON.parse(readFileSync('docs/integrations/release-pending-migrations.json', 'utf8'));
const restoredHistory = JSON.parse(readFileSync('docs/integrations/restored-supabase-history.json', 'utf8'));
if (releasePending.migrations.length) assert.equal(releasePending.status, 'pending_owner_review');
assert.equal(releasePending.migrations.some(record => record.version === '20261217100500'), false,
  'the archived pre-hotfix hydration filename must not re-enter the executable pending ledger');
const observedHistory = JSON.parse(readFileSync('docs/integrations/observed-production-migration-applications.json', 'utf8'));
assert.equal(observedHistory.status, 'observed_applied_in_production');
function observedApprovedSource(version, file) {
  const records = observedHistory.migrations.filter(record => record.version === version);
  assert.equal(records.length, 1);
  const [record] = records;
  assert.equal(record.file, file);
  assert.equal(record.owner_review, 'approved');
  assert.equal(record.approved_source_sha256, createHash('sha256').update(readFileSync('supabase/migrations/' + file, 'utf8').replace(/\r\n?/g, '\n')).digest('hex'));
  assert.ok(!restoredHistory.release_pending_migrations.some(entry => entry.version === version));
  assert.ok(!releasePending.migrations.some(entry => entry.version === version));
  return record;
}
const hydrationSource = observedApprovedSource('20261218135542', '20261218135542_allow_legacy_customer_contact_profile_hydration.sql');
assert.ok(hydrationSource && hydrationSource.file === '20261218135542_allow_legacy_customer_contact_profile_hydration.sql',
  'hydration coverage must follow its recorded post-hotfix source version');
const hydrationRetimestamp = restoredHistory.retimestamped_applied_migrations.find(record =>
  record.old_file === '20261217100500_allow_legacy_customer_contact_profile_hydration.sql' &&
  record.new_file === hydrationSource.file);
assert.ok(hydrationRetimestamp && hydrationRetimestamp.archived_file ===
  'supabase/reconciled-migrations/20261217100500_allow_legacy_customer_contact_profile_hydration.sql',
  'the original hydration source must remain archived and hash-reconciled');
const projectionGate = releasePending.migrations.find(record => record.version === '20261217120000');
const projectionObservation = observedHistory.migrations.find(record => record.version === '20261217120000');
assert.equal(Number(Boolean(projectionGate)) + Number(Boolean(projectionObservation)), 1,
  'Profile projection must have exactly one release state.');
if (projectionGate) {
  assert.equal(projectionGate.owner_review, 'pending');
  assert.match(projectionGate.reason, /pending owner review/i);
} else {
  assert.equal(projectionObservation.file, '20261217120000_customer_profile_conflict_count_projection.sql');
  assert.equal(projectionObservation.sha256, createHash('sha256').update(profileConflictProjectionMigration.replace(/\r\n?/g, '\n')).digest('hex'));
  assert(Number.isInteger(projectionObservation.database_statement_count) && projectionObservation.database_statement_count > 0);
}
const unifiedIdentityGate = releasePending.reconciliation_archive.find(record => record.version === '20261214100000');
assert.ok(unifiedIdentityGate && /owner review/i.test(unifiedIdentityGate.reason), 'unified identity remains owner-gated');
assert.equal(unifiedIdentityGate.current_release_gate, 'owner_review_required');
assert.equal(unifiedIdentityGate.reconciliation_status, 'pending_owner_review');
assert.equal(unifiedIdentityGate.previous_reconciliation_status, 'approved_pending_apply');
assert.match(unifiedIdentityGate.reason, /normalization-parity/i, 'normalization differences stay in the owner-review gate');
// Preserve the historical pre-hotfix review hold above; the actual post-hotfix
// source has since been approved and observed in protected production history.
const unifiedIdentityHistoryGate = observedApprovedSource('20261218135529', '20261218135529_customer_unified_identity.sql');
assert.ok(unifiedIdentityHistoryGate.approved_at, 'the applied source requires recorded owner approval');
console.log('PASS: phone normalization and auth/profile/MFA wiring contracts.');

// A lightweight Postgres simulation proves the migration's backfill, conflict
// inventory, bidirectional profile sync, verified-phone uniqueness guard, and
// Auth email/phone propagation without connecting to production.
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

await db.exec(migration);
await db.exec(legacyHydrationMigration);
await db.exec(profileConflictProjectionMigration);
assert.match(dobContactSyncMigration, /v_phone_changed := new\.phone is distinct from old\.phone/);
assert.match(dobContactSyncMigration, /v_whatsapp_changed := new\.whatsapp_number is distinct from old\.whatsapp_number/);
assert.match(dobContactSyncMigration, /when v_phone_changed then coalesce\(excluded\.phone_number/);
assert.match(dobContactSyncMigration, /when v_whatsapp_changed then coalesce\(excluded\.whatsapp_number/);
await db.exec(dobContactSyncMigration);

// The new contact-recovery migration updates the shared canonicalizer. Execute
// the exact normalizer definitions in this isolated harness (the remaining
// migration functions require the newer customer-identity schema and are
// covered by the dedicated migration contract tests).
function migrationFunction(source, name) {
  const start = source.indexOf(`create or replace function studioflow_android_private.${name}`);
  const end = source.indexOf('$$;', start);
  assert.ok(start >= 0 && end > start, `missing private function ${name}`);
  return source.slice(start, end + 3);
}
await db.exec(migrationFunction(contactRecoveryMigration, 'normalize_phone_e164'));
await db.exec(migrationFunction(contactRecoveryMigration, 'normalize_indian_phone'));

for (const value of [
  '9876543210',
  '+91 98765 43210',
  '919876543210',
  '09876543210',
  '+14155552671',
  '0091 98765 43210',
  '+91 09876 543210',
]) {
  const databaseValue = (await db.query(
    'select studioflow_android_private.normalize_phone_e164($1) as value', [value]
  )).rows[0].value;
  assert.equal(databaseValue, normalizeCustomerPhone(value),
    `client and database E.164 normalization must agree for ${value}`);
}

// Recreate divergent legacy contact values for one Auth user. DOB-only
// updates in either direction must not copy unchanged, potentially stale
// contact fields across the two profile records.
await db.exec(`
  alter table public.profiles disable trigger studioflow_guard_shared_contact_update;
  alter table public.profiles disable trigger studioflow_shared_customer_profile_sync;
  alter table public.studioflow_android_profiles disable trigger studioflow_guard_customer_contact_update;
  alter table public.studioflow_android_profiles disable trigger studioflow_customer_shared_profile_sync;
  update public.profiles
     set phone = '+918888888888',
         phone_number = '+918888888888'
   where id = '${id(1)}';
  -- Keep the divergent legacy contact unique. +919876543219 is already
  -- claimed by Auth user id(8)'s WhatsApp metadata below and is reserved for
  -- the explicit 23505 conflict assertion later in this regression.
  update public.studioflow_android_profiles
     set phone = '+917777777777'
   where customer_id = '${id(1)}';
  alter table public.profiles enable trigger studioflow_guard_shared_contact_update;
  alter table public.profiles enable trigger studioflow_shared_customer_profile_sync;
  alter table public.studioflow_android_profiles enable trigger studioflow_guard_customer_contact_update;
  alter table public.studioflow_android_profiles enable trigger studioflow_customer_shared_profile_sync;
`);
await db.query(
  'update public.studioflow_android_profiles set date_of_birth=$1 where customer_id=$2',
  ['1990-02-11', id(1)],
);
const dobSynced = (await db.query(
  'select date_of_birth::text as date_of_birth, phone, phone_number from public.profiles where id=$1',
  [id(1)],
)).rows[0];
assert.deepEqual(dobSynced, {
  date_of_birth: '1990-02-11',
  phone: '+918888888888',
  phone_number: '+918888888888',
}, 'private-profile DOB updates preserve unrelated shared contact fields');
const customerAfterPrivateDob = (await db.query(
  'select date_of_birth::text as date_of_birth, phone, whatsapp_number from public.studioflow_android_profiles where customer_id=$1',
  [id(1)],
)).rows[0];
assert.deepEqual(customerAfterPrivateDob, {
  date_of_birth: '1990-02-11',
  phone: '+917777777777',
  whatsapp_number: '+919876543210',
}, 'private-profile DOB updates preserve the customer contact fields');
await db.query(
  'update public.profiles set date_of_birth=$1 where id=$2',
  ['1990-02-12', id(1)],
);
const customerAfterSharedDob = (await db.query(
  'select date_of_birth::text as date_of_birth, phone, whatsapp_number from public.studioflow_android_profiles where customer_id=$1',
  [id(1)],
)).rows[0];
assert.deepEqual(customerAfterSharedDob, {
  date_of_birth: '1990-02-12',
  phone: '+917777777777',
  whatsapp_number: '+919876543210',
}, 'shared-profile DOB updates preserve the Customer App contact fields');
await assert.rejects(
  db.query(
    'update public.studioflow_android_profiles set whatsapp_number=$1 where customer_id=$2',
    ['+919876543219', id(1)],
  ),
  (error) => error.code === '23505',
  'a genuine conflicting WhatsApp change still fails closed',
);

const count = async (sql) => Number((await db.query(sql)).rows[0].count);
assert.equal(await count('select count(*)::int as count from public.profiles'), 2,
  'existing Customer App users receive shared profile rows');
assert.equal(await count('select count(*)::int as count from public.profiles p join public.studioflow_android_profiles ap on ap.customer_id=p.id'), 2,
  'every existing customer profile links to a shared profile');

// Profile reads use an INSERT .. ON CONFLICT hydration path. The guards must
// preserve the caller's own inventoried legacy contacts without turning them
// into verified Auth phone identities or allowing a new account to claim them.
for (const [legacyId, expectedName, otherId] of [
  [id(1), 'First Customer', id(2)],
  [id(2), 'Second Customer', id(1)],
]) {
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [legacyId]);
  const legacyProfile = (await db.query(
    'select studioflow_android_private.profile() as profile'
  )).rows[0].profile;
  assert.equal(legacyProfile.full_name, expectedName,
    'an account with a shared legacy contact can load its customer profile');
  assert.ok(legacyProfile.phone,
    'legacy phone contact remains readable after profile hydration');
  assert.equal(legacyProfile.phone_identity_conflict_count, 1,
    'the profile RPC returns only the caller’s count of conflicting Auth IDs');
  assert.equal(Object.hasOwn(legacyProfile, 'phone_identity_conflicts'), false,
    'the profile RPC does not return conflict phone lists');
  assert.equal(Object.hasOwn(legacyProfile, 'customer_ids'), false,
    'the profile RPC does not return conflict Auth ID arrays');
  assert.equal(JSON.stringify(legacyProfile).includes(otherId), false,
    'the caller-only conflict projection does not reveal another Auth ID');
  assert.equal((await db.query(
    'select phone_confirmed_at from auth.users where id=$1', [legacyId]
  )).rows[0].phone_confirmed_at, null,
    'legacy profile hydration does not verify or transfer an Auth phone');
}
await db.query("select set_config('request.jwt.claim.sub','',false)");

// A main-platform account can have a shared profile but no customer extension.
// Opening the Customer App hydrates the same name/contact/DOB/avatar from that
// shared profile instead of creating a blank disconnected record.
await db.query(`
  insert into auth.users(id,email,raw_user_meta_data)
  values ('${id(5)}','hydrated@example.invalid','{"full_name":"Hydrated Customer"}')
`);
assert.equal(await count(`select count(*)::int as count from public.profiles where id='${id(5)}'`), 0,
  'an unrelated/shared Auth user without an explicit customer identity does not get a manufactured profile row');
await db.query(`
  insert into public.profiles(id,email,full_name,role)
  values ('${id(5)}','hydrated@example.invalid','Hydrated Customer','customer')
`);
await assert.rejects(
  db.query(`update public.profiles set phone_number='9876543219' where id='${id(5)}'`),
  /already associated with another (?:Nexora )?account/i,
  'a main-platform profile cannot claim a phone stored only in another Auth user metadata',
);
await db.query(`
  update public.profiles
  set phone='9876543214', phone_number='9876543214',
      whatsapp='+919876543214', whatsapp_number='+919876543214',
      date_of_birth='1995-04-20', customer_avatar_path='${id(5)}/photos/avatar.jpg'
  where id='${id(5)}'
`);
await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id(5)]);
const hydrated = (await db.query('select studioflow_android_private.profile() as profile')).rows[0].profile;
assert.equal(hydrated.full_name,'Hydrated Customer');
assert.equal(hydrated.phone,'+919876543214');
assert.equal(hydrated.whatsapp_number,'+919876543214');
assert.equal(hydrated.date_of_birth,'1995-04-20');
assert.equal((await db.query(`select photo_path from public.studioflow_android_profiles where customer_id='${id(5)}'`)).rows[0].photo_path,`${id(5)}/photos/avatar.jpg`);
await db.query("select set_config('request.jwt.claim.sub','',false)");

assert.equal(await count('select count(*)::int as count from studioflow_android_private.phone_identity_conflicts'), 1,
  'ambiguous legacy phone contacts are recorded, not auto-merged');

// Simulate the existing Auth signup trigger that captures customer WhatsApp
// metadata into studioflow_android_profiles. This is the critical email-based
// signup path where auth.users.phone remains null.
await db.exec(`
  create function studioflow_android_private.test_capture_customer_whatsapp()
  returns trigger
  language plpgsql
  as $function$
  begin
    if nullif(new.raw_user_meta_data->>'whatsapp_number','') is not null then
      insert into public.studioflow_android_profiles(
        customer_id, full_name, phone, whatsapp_number
      ) values (
        new.id,
        coalesce(new.raw_user_meta_data->>'full_name',''),
        coalesce(new.raw_user_meta_data->>'whatsapp_number',''),
        new.raw_user_meta_data->>'whatsapp_number'
      );
    end if;
    return new;
  end;
  $function$;
  create trigger test_capture_customer_whatsapp
  after insert on auth.users
  for each row execute function studioflow_android_private.test_capture_customer_whatsapp();
`);
await assert.rejects(
  db.query(`insert into auth.users(id,email,raw_user_meta_data)
    values ('${id(6)}','duplicate-contact@example.invalid',
      '{"full_name":"Duplicate","role":"customer","whatsapp_number":"+919876543210"}')`),
  /already associated with another Nexora account/i,
  'an email-based signup cannot attach a phone/WhatsApp contact already held by another customer identity',
);
assert.equal(await count(`select count(*)::int as count from auth.users where id='${id(6)}'`), 0,
  'a duplicate email-signup contact rolls back the entire Auth user insert');
await assert.rejects(
  db.query(`insert into auth.users(id,email,raw_user_meta_data)
    values ('${id(9)}','metadata-only-duplicate@example.invalid',
      '{"full_name":"Duplicate metadata","role":"customer","whatsapp_number":"+919876543219"}')`),
  /already associated with another Nexora account/i,
  'an Auth user metadata contact without a shared/customer profile row still blocks a duplicate email signup',
);
assert.equal(await count(`select count(*)::int as count from auth.users where id='${id(9)}'`), 0,
  'the metadata-only duplicate contact rolls back the Auth user insert');
await assert.rejects(
  db.query(`insert into auth.users(id,email,phone,phone_confirmed_at,raw_user_meta_data)
    values ('${id(10)}','metadata-phone@example.invalid','+919876543219',now(),'{}')`),
  /already associated with another account contact/i,
  'a phone-auth signup cannot claim a number stored only in another Auth user metadata',
);
assert.equal(await count(`select count(*)::int as count from auth.users where id='${id(10)}'`), 0,
  'the metadata-only phone identity collision rolls back Auth phone signup');

const normalizer = await db.query(`
  select
    studioflow_android_private.normalize_phone_e164('9876543210') as national,
    studioflow_android_private.normalize_phone_e164('+91 98765 43210') as international,
    studioflow_android_private.normalize_phone_e164('1234567890') as invalid
`);
assert.deepEqual(normalizer.rows[0], {
  national: '+919876543210',
  international: '+919876543210',
  invalid: null,
});

await assert.rejects(
  db.query(`insert into auth.users(id,email,phone,raw_user_meta_data) values ('${id(3)}','blocked@example.invalid','+919876543210','{"role":"customer"}')`),
  /already associated with another account contact/i,
  'a new Auth identity cannot reuse an ambiguous legacy customer contact',
);
await assert.rejects(
  db.query(`update auth.users set phone='+919876543210' where id='${id(1)}'`),
  /already associated with another account contact/i,
  'an existing account cannot claim a phone that is still attached to a different account contact',
);

// A new, unclaimed phone can become an Auth identity and is mirrored to the
// shared profile. The customer-specific profile is subsequently hydrated and
// remains attached to the same Auth UUID.
await db.query(`
  insert into auth.users(id,email,phone,phone_confirmed_at,raw_user_meta_data)
  values ('${id(3)}','third@example.invalid','+919876543211',now(),'{"full_name":"Third Customer","role":"customer"}')
`);
let row = (await db.query(`select email,full_name,phone,role from public.profiles where id='${id(3)}'`)).rows[0];
assert.deepEqual(row, {
  email: 'third@example.invalid',
  full_name: 'Third Customer',
  phone: '+919876543211',
  role: 'customer',
});
await db.query(`
  insert into public.studioflow_android_profiles(customer_id,full_name,phone,whatsapp_number)
  values ('${id(3)}','Third Customer','+919876543211','+919876543211')
`);
await db.query(`update public.profiles set full_name='Updated from main app' where id='${id(3)}'`);
assert.equal((await db.query(`select full_name from public.studioflow_android_profiles where customer_id='${id(3)}'`)).rows[0].full_name,
  'Updated from main app', 'main profile edits propagate into the customer profile');
await db.query(`update public.profiles set phone_number='9876543216', whatsapp='+919876543216' where id='${id(3)}'`);
const syncedContact = (await db.query(`select phone,whatsapp_number from public.studioflow_android_profiles where customer_id='${id(3)}'`)).rows[0];
assert.deepEqual(syncedContact, { phone: '9876543216', whatsapp_number: '+919876543216' },
  'main-platform phone_number and whatsapp fields propagate even when legacy mirror columns were not edited');
await db.query(`update public.studioflow_android_profiles set full_name='Updated from customer app' where customer_id='${id(3)}'`);
assert.equal((await db.query(`select full_name from public.profiles where id='${id(3)}'`)).rows[0].full_name,
  'Updated from customer app', 'customer profile edits propagate into the shared profile');

// Phone values are normalized to E.164 before Supabase's existing unique phone index runs.
await db.query(`
  insert into auth.users(id,email,phone,phone_confirmed_at,raw_user_meta_data)
  values ('${id(4)}','canonical@example.invalid','9876543213',now(),'{"role":"customer"}')
`);
assert.equal((await db.query(`select phone from auth.users where id='${id(4)}'`)).rows[0].phone,
  '+919876543213', 'new Indian phone identities are canonicalized at the Auth boundary');

// Auth email and verified phone remain authoritative identity fields.
await db.query(`update auth.users set email='third-updated@example.invalid', phone='+919876543212' where id='${id(3)}'`);
row = (await db.query(`select email,phone from public.profiles where id='${id(3)}'`)).rows[0];
assert.deepEqual(row, { email: 'third-updated@example.invalid', phone: '+919876543212' });
assert.equal((await db.query(`select phone from public.studioflow_android_profiles where customer_id='${id(3)}'`)).rows[0].phone,
  '+919876543212', 'a verified Auth phone updates the customer contact view');
await assert.rejects(
  db.query(`insert into auth.users(id,email,phone,phone_confirmed_at) values ('${id(6)}','sixth@example.invalid','+919876543212',now())`),
  /already associated with another account contact/i,
  'a second Auth account cannot claim another customer’s verified phone',
);

assert.equal(await count('select count(*)::int as count from auth.users'), 6);
assert.equal(await count(`select count(*)::int as count
  from auth.users u
  where (
    u.raw_user_meta_data->>'role' = 'customer'
    or u.raw_user_meta_data ? 'customer_referral_code'
    or exists(select 1 from public.studioflow_android_profiles ap where ap.customer_id=u.id)
  )
  and not exists(select 1 from public.profiles p where p.id=u.id)`), 0,
  'every explicit customer identity remains attached to one shared profile');
assert.equal(await count(`select count(*)::int as count from public.profiles where id='${id(8)}'`), 0,
  'an unrelated Auth identity with contact metadata but no customer role does not gain a shared salon profile');
await db.close();
console.log('PASS: PGlite verified identity migration, legacy conflict handling, profile synchronization, Auth email/phone synchronization and duplicate phone prevention.');
