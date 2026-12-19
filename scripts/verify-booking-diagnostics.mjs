import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const read = (path) => readFileSync(path, 'utf8');
const bookingModal = read('src/components/BookingModal.tsx');
const dobHelper = read('src/lib/customerBirthDate.ts');
const diagnostic = read('src/components/EnvironmentDiagnostic.tsx');
const edgeEmail = read('supabase/functions/studioflow-booking-emails/index.ts');
const nodeEmail = read('server/bookingEmail.ts');

const dobBundle = await build({
  entryPoints: ['src/lib/customerBirthDate.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const dobModule = await import(
  `data:text/javascript;base64,${Buffer.from(dobBundle.outputFiles[0].text).toString('base64')}`
);
const { bookingBirthDateError, bookingBirthDateBounds } = dobModule;

// Date inputs are ISO calendar dates, not localized display strings. Verify
// the bounds and strict calendar validation without parsing through local time.
assert.deepEqual(bookingBirthDateBounds('2026-12-17'), {
  minDob: '1906-12-17',
  maxDob: '2008-12-17',
});
assert.equal(bookingBirthDateError('2008-12-17', '2026-12-17'), '',
  'the exact 18th birthday is a valid DOB');
assert.match(bookingBirthDateError('2008-12-18', '2026-12-17'), /at least 18 years old/);
assert.match(bookingBirthDateError('1906-12-16', '2026-12-17'), /on or after/);
assert.match(bookingBirthDateError('2000-02-30', '2026-12-17'), /valid date of birth/);
assert.match(dobHelper, /new Date\(value \+ 'T00:00:00Z'\)/,
  'DOB validation must use a stable UTC calendar check, not a local-midnight timezone conversion');
assert.match(bookingModal, /type="date"[\s\S]*?required/,
  'booking DOB remains a required date field');
assert.match(bookingModal, /supabase\.rpc\('studioflow_save_booking_birth_date',\s*\{\s*p_dob:\s*guestDob\s*\}\)/,
  'the validated YYYY-MM-DD value is passed directly as the PostgreSQL date argument');
assert.match(bookingModal, /bookingBirthDateError\(guestDob\)/,
  'invalid DOBs receive field-level validation before the payment step');

// Database-sync regression is executed by verify-unified-customer-identity.mjs
// against PGlite. These source contracts ensure the migration is wired to that
// test and only propagates source contact fields when the corresponding value
// actually changes.
const dobSyncMigration = read('supabase/migrations/20261218135544_customer_dob_sync_only_changed_contacts.sql');
assert.match(dobSyncMigration, /v_phone_changed := new\.phone is distinct from old\.phone/);
assert.match(dobSyncMigration, /v_whatsapp_changed := new\.whatsapp_number is distinct from old\.whatsapp_number/);
assert.match(dobSyncMigration, /phone_number = case[\s\S]*?when v_phone_changed then/);
assert.match(dobSyncMigration, /whatsapp_number = case[\s\S]*?when v_whatsapp_changed then/);
assert.match(dobSyncMigration, /revoke all on function studioflow_android_private\.sync_customer_profile_to_shared\(\)[\s\S]*?from public, anon, authenticated/);
assert.match(dobSyncMigration, /create or replace function studioflow_android_private\.sync_shared_profile_to_customer\(\)[\s\S]*?else null[\s\S]*?end;/, 'reverse sync ignores contact fields unless those fields changed');

// The diagnostic now asks for the UUID of a real booking. It cannot invent a
// pseudo-reference that the protected endpoint will reject.
assert.match(diagnostic, /const \[testBookingId, setTestBookingId\] = useState\(''\)/);
assert.match(diagnostic, /const bookingRef = testBookingId\.trim\(\)/);
assert.match(diagnostic, /\^\[0-9a-f\]\{8\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{12\}\$/i);
assert.match(diagnostic, /bookingRef,/);
assert.doesNotMatch(diagnostic, /bookingRef:\s*`TEST-/,
  'the diagnostic must not submit synthetic TEST- booking references');
assert.match(diagnostic, /recipient must exactly match the email saved on that booking/);
assert.match(diagnostic, /flex flex-col gap-2/);
assert.match(diagnostic, /w-full sm:w-auto/);

// Keep the API contract strict: UUID, authenticated session, row visibility,
// owner/customer match and stored recipient equality remain server-enforced.
for (const [runtime, source] of [['Node', nodeEmail], ['Edge', edgeEmail]]) {
  assert.match(source, /UUID\.test\(bookingRef\)/, `${runtime} runtime validates a booking UUID`);
  assert.match(source, /storedBooking|studioflow_bookings/, `${runtime} runtime loads a stored booking`);
  assert.match(source, /booking\.owner_id !== user\.id && booking\.customer_id !== user\.id/,
    `${runtime} runtime keeps booking ownership checks`);
  assert.match(source, /Booking email recipient must match the email saved on the booking/,
    `${runtime} runtime binds recipients to the stored booking`);
}

console.log('PASS: DOB ISO-date validation and field wiring; real booking UUID diagnostic; mobile layout; Node/Edge booking ownership and recipient contracts.');
