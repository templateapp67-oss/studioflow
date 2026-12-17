import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

const [app, profileHook, appointments, deepLink, legacyMigration, rlsMigration] = await Promise.all([
  read('../src/components/CustomerApp.tsx'),
  read('../src/components/customer/useCustomerProfile.ts'),
  read('../src/components/customer/Appointments.tsx'),
  read('../src/lib/bookingDeepLink.ts'),
  read('../supabase/migrations/20261217100500_allow_legacy_customer_contact_profile_hydration.sql'),
  read('../supabase/migrations/20261217133000_harden_customer_phone_conflict_inventory.sql'),
]);

assert.match(profileHook, /isCustomerIdentityConflictError/);
assert.match(profileHook, /code==='23505'/);
assert.match(profileHook, /identityConflict=isCustomerIdentityConflictError\(e\)/);
assert.match(app, /if\(needsGoogleProfileCompletion&&tab!=='bookings'\)return/,
  'Google profile completion must not hide a bookings deep link');
assert.match(app, /\(account\.failed\|\|needsGoogleProfileCompletion\)&&<section/);
assert.match(app, /account\.loaded&&account\.failed&&tab!=='bookings'/,
  'profile failures must not suppress the authenticated bookings tab');
assert.match(app, /account\.identityConflict\?['"]Your customer profile needs phone\/WhatsApp review['"]/);
assert.match(app, /Sign out & switch account/);
assert.match(app, /studioflow_bookings'\)\.select\('\*'\)\.eq\('customer_id',uid\)/,
  'booking queries remain scoped to the current Auth UID');
assert.match(appointments, /resolveOwnedBooking\(bookings,linkedBooking,signedIn\)/,
  'deep links resolve only against already-authorized owned bookings');
assert.match(deepLink, /params\.get\('tab'\) !== 'bookings'/);
assert.match(legacyMigration, /legacy\.phone_e164 = r\.phone_e164/);
assert.match(legacyMigration, /new\.customer_id = any\(legacy\.customer_ids\)/);
assert.match(legacyMigration, /new\.id = any\(legacy\.customer_ids\)/);
assert.match(rlsMigration, /enable row level security/i);
assert.match(rlsMigration, /revoke all on table[\s\S]*public, anon, authenticated/i);
assert.match(rlsMigration, /grant select on table[\s\S]*service_role/i);
assert.doesNotMatch(app, /update\(['"]auth\.users['"]\)/,
  'no browser-side Auth identity merge or phone reassignment is permitted');

console.log('PASS: customer profile conflict classification, booking deep-link recovery, owner-scoped booking resolution, legacy exception safeguards and conflict-inventory RLS.');
