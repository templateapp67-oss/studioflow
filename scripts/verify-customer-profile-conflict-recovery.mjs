import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const [app, profileHook, profileUi, appointments, deepLink, legacyMigration, rlsMigration, recoveryMigration, phoneNormalizer] = await Promise.all([
  read('../src/components/CustomerApp.tsx'),
  read('../src/components/customer/useCustomerProfile.ts'),
  read('../src/components/customer/Profile.tsx'),
  read('../src/components/customer/Appointments.tsx'),
  read('../src/lib/bookingDeepLink.ts'),
  read('../supabase/migrations/20261217100500_allow_legacy_customer_contact_profile_hydration.sql'),
  read('../supabase/migrations/20261217133000_harden_customer_phone_conflict_inventory.sql'),
  read('../supabase/migrations/20261218080000_customer_profile_contact_conflict_recovery.sql'),
  read('../src/lib/customerPhoneIdentity.ts'),
]);

assert.match(profileHook, /export function isCustomerIdentityConflictError/);
assert.match(profileHook, /const result=await readCustomerProfile\\(uid\\)/,
  'the authenticated customer profile must be loaded independently from preferences');
assert.match(profileHook, /catch\\(e\\)\\{preferencesError=message\\(e\\);\\}/,
  'a preferences failure must not turn a successful own-profile read into account.failed');
assert.match(profileHook, /setState\\(\\{uid,\\.\\.\\.result,identityConflict,preferences,loaded:true,failed:false\\}\\)/,
  'the profile state remains loaded after an independent preferences failure');
assert.match(profileHook, /if\(!isCustomerIdentityConflictError\(error\)\)throw error/);
assert.match(profileHook, /from\('studioflow_android_profiles'\)[\s\S]*eq\('customer_id',uid\)\.maybeSingle\(\)/,
  "conflict fallback must read only the current user's RLS-scoped row");
assert.doesNotMatch(profileHook, /code==='23505'\s*&&\s*\/phone\|whatsapp\|contact\|identity/,
  'unrelated unique violations must not be classified as contact conflicts');
assert.match(profileHook, /studioflow_customer_update_non_contact_details/);
assert.match(profileHook, /studioflow_customer_update_contact_details/);
const saveDetailsSource = profileHook.slice(
  profileHook.indexOf('async function saveDetails'),
  profileHook.indexOf('async function uploadPhoto'),
);
const activeUidCheck = saveDetailsSource.indexOf('if(current.current!==uid)');
const contactRpcCall = saveDetailsSource.indexOf("supabase.rpc('studioflow_customer_update_contact_details'");
assert.ok(activeUidCheck >= 0 && activeUidCheck < contactRpcCall,
  'the active Auth UID must be rechecked after the non-contact RPC and before the contact RPC');
assert.match(profileHook, /Your name and date of birth were saved/);

assert.match(app, /account\.loaded&&account\.failed&&tab!=='bookings'/,
  'genuine profile failures must not suppress the bookings tab');
const fullPageStart=app.indexOf("if(session&&account.loaded&&account.failed&&tab!=='bookings')");
const bookingsBranch=app.indexOf(":tab==='bookings'?", fullPageStart);
assert.ok(fullPageStart>=0 && bookingsBranch>fullPageStart, 'full-page recovery guard must be found before tab rendering');
assert.doesNotMatch(
  app.slice(fullPageStart,bookingsBranch),
  /account\.identityConflict/,
  'contact ambiguity must not select the full-page error experience',
);

assert.match(profileUi, /account\.identityConflict&&<section/);
assert.match(profileUi, /Review phone \/ WhatsApp/);
assert.match(profileUi, /NEXORA_KNOWLEDGE_BASE_URL/);
assert.match(profileUi, /No accounts have been merged/);

assert.match(appointments, /resolveOwnedBooking\(bookings,linkedBooking,signedIn\)/,
  'deep links resolve only against already-authorized owned bookings');
assert.match(deepLink, /params\.get\('tab'\) !== 'bookings'/);
assert.match(legacyMigration, /legacy\.phone_e164 = r\.phone_e164/);
assert.match(legacyMigration, /new\.customer_id = any\(legacy\.customer_ids\)/);
assert.match(legacyMigration, /new\.id = any\(legacy\.customer_ids\)/);
assert.match(rlsMigration, /enable row level security/i);
assert.match(rlsMigration, /revoke all on table[\s\S]*public, anon, authenticated/i);
assert.match(rlsMigration, /grant select on table[\s\S]*service_role/i);

assert.match(phoneNormalizer, /0091\[6-9\]/);
assert.match(recoveryMigration, /normalize_phone_e164\(p_phone\)/);
assert.ok(recoveryMigration.includes("if v_digits ~ '^0091[6-9][0-9]{9}
assert.match(recoveryMigration, /create or replace function studioflow_android_private\.update_customer_non_contact_details/);
assert.match(recoveryMigration, /create or replace function studioflow_android_private\.update_customer_contact_details/);
assert.match(recoveryMigration, /after update of phone, whatsapp_number/i,
  'identity refresh should not run for name or date-of-birth-only changes');
assert.match(recoveryMigration, /studioflow\.customer_profile_minimal_write/,
  'minimal profile recovery must suppress identity rehydration side effects during the seed insert');
assert.match(recoveryMigration, /grant execute on function public\.studioflow_customer_update_non_contact_details/);
assert.match(recoveryMigration, /grant execute on function public\.studioflow_customer_update_contact_details/);

assert.doesNotMatch(app, /update\(['"]auth\.users['"]\)/,
  'no browser-side Auth identity merge or phone reassignment is permitted');

console.log('PASS: non-blocking profile recovery, Auth-UID-only fallback, contact-only identity checks, independent non-contact saves, normalization parity, bookings ownership and conflict-inventory RLS.');
"),
  'the shared Auth/contact E.164 normalizer must canonicalize 0091 before any uniqueness guard');
assert.match(recoveryMigration, /create or replace function studioflow_android_private\.update_customer_non_contact_details/);
assert.match(recoveryMigration, /create or replace function studioflow_android_private\.update_customer_contact_details/);
assert.match(recoveryMigration, /after update of phone, whatsapp_number/i,
  'identity refresh should not run for name or date-of-birth-only changes');
assert.match(recoveryMigration, /studioflow\.customer_profile_minimal_write/,
  'minimal profile recovery must suppress identity rehydration side effects during the seed insert');
assert.match(recoveryMigration, /grant execute on function public\.studioflow_customer_update_non_contact_details/);
assert.match(recoveryMigration, /grant execute on function public\.studioflow_customer_update_contact_details/);

assert.doesNotMatch(app, /update\(['"]auth\.users['"]\)/,
  'no browser-side Auth identity merge or phone reassignment is permitted');

console.log('PASS: non-blocking profile recovery, Auth-UID-only fallback, contact-only identity checks, independent non-contact saves, normalization parity, bookings ownership and conflict-inventory RLS.');
