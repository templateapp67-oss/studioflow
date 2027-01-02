// Runtime + static checks for the owner booking/payment alert preference guard.
//
// The `/notifications` switch is only real if the senders consult it. This
// suite bundles `registry_payload`-free code only: it runs the shared guard
// (`supabase/functions/_shared/bookingNotificationPreference.ts`) offline and
// then asserts that every OWNER-facing alert path is either wired to the guard
// or explicitly documented as a customer-facing send that must not be gated.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

/* ------------------------------------------------------------------ */
/* 1. Run the real guard offline                                      */
/* ------------------------------------------------------------------ */
const suite = await build({
  entryPoints: ['supabase/functions/_shared/bookingNotificationPreference.test.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
});
const source = suite.outputFiles[0].text;
await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

/* ------------------------------------------------------------------ */
/* 2. The guard is the only place the decision is encoded             */
/* ------------------------------------------------------------------ */
const stripComments = (text) => text
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
const guard = stripComments(readFileSync('supabase/functions/_shared/bookingNotificationPreference.ts', 'utf8'));
assert.match(guard, /export function ownerBookingAlertsEnabled/, 'the guard exports the single decision helper');
assert.match(guard, /!== false/, 'only an explicit false disables alerts (fail open)');
assert.match(guard, /raw_user_meta_data/, 'the guard reads the account mirror written by updateUser');
assert.match(guard, /booking_notifications_enabled/, 'the guard reads the documented metadata key');
assert.doesNotMatch(guard, /localStorage|window\./, 'the Edge guard never touches browser storage');

/* ------------------------------------------------------------------ */
/* 3. Inventory every sender, and prove the gate is reflected          */
/* ------------------------------------------------------------------ */
const functionsDir = 'supabase/functions';
const functions = readdirSync(functionsDir)
  .filter((name) => name !== '_shared')
  .map((name) => ({ name, source: readFileSync(join(functionsDir, name, 'index.ts'), 'utf8') }));

// Every sender is classified. A sender that addresses the OWNER must consult
// the guard; a sender that addresses the CUSTOMER is its own consent surface and
// must say so in code. Anything unclassified fails this suite, so a new sender
// cannot slip in without a decision.
const OWNER_ALERT_SENDERS = new Map([
  // Only the daily staff count is a salon-side booking alert. Customer templates
  // have their own consent checks and do not use the device switch.
  ['salon-wa-hub', 'optional daily team booking count'],
]);

const CUSTOMER_FACING = new Map([
  ['studioflow-booking-emails', 'customer booking confirmation email'],
  ['studioflow-booking-invoices', 'owner-initiated customer invoice PDF email'],
  ['studioflow-payments', 'customer payment receipt email'],
  ['studioflow-customer-retention', 'customer WhatsApp retention reminder'],
  ['studioflow-whatsapp-booking', 'customer WhatsApp booking test flow'],
  ['studioflow-booking-whatsapp-reminder', 'customer transactional appointment reminder with per-booking consent and STOP recheck'],
  ['studioflow-email-retry', 'customer transactional email retry'],
  ['studioflow-welcome-whatsapp', 'customer welcome WhatsApp'],
  ['studioflow-campaign-whatsapp', 'customer marketing campaign'],
  ['studioflow-auth-email-hook', 'account security email to the signing-in user'],
  ['nexora-registration-otp', 'one-time consented WhatsApp verification for first-time customer registration; not a booking notification'],
  ['resend-webhook', 'delivery status webhook, no recipient (no outbound alert)'],
  ['nexora-whatsapp-webhook', 'customer WhatsApp reply and payment receipt'],
  // Senders with no book/reminder/payment alert to the owner at all.
  ['iron-ink-public', 'public enquiry intake, no outbound alert'],
  ['nexora-mobile-qr', 'customer UPI QR payment, no outbound alert'],
  ['nexora-whatsapp-connect', 'salon WhatsApp connection setup, no outbound alert'],
  ['snapshot-accounts', 'scheduled account snapshot, no outbound alert'],
  ['studioflow-map-locations', 'customer map lookup, no outbound alert'],
  ['studioflow-service-ai-images', 'image generation, no outbound alert'],
  ['studioflow-subscriptions', 'subscription records, no outbound alert'],
  ['studioflow-tawk-connect', 'support widget token, no outbound alert'],
  ['submit-landing-lead', 'landing lead intake, no outbound alert'],
  ['staff-attendance', 'Owner-authenticated manual attendance API, no outbound notification'],
]);

for (const fn of functions) {
  const owner = OWNER_ALERT_SENDERS.get(fn.name);
  const customer = CUSTOMER_FACING.get(fn.name);
  assert.ok(owner || customer, `sender ${fn.name} is neither an owner alert path nor a documented customer-facing send`);
  assert.ok(!(owner && customer), `${fn.name} cannot be both an owner alert and a customer send`);
  if (owner) {
    assert.match(fn.source, /bookingNotificationPreference|ownerBookingAlertsEnabled/,
      `${fn.name} alerts the owner and must consult the shared guard`);
    assert.match(fn.source, /suppressedReason|owner_booking_notifications_disabled/,
      `${fn.name} must log the suppression reason when the owner opted out`);
  } else {
    // The inverse rule: customer messages are their own consent surface. Gating
    // them on the owner's device switch would silence receipts/reminders that the
    // owner never controlled, so no customer sender may import the owner guard.
    assert.doesNotMatch(fn.source, /ownerBookingAlertsEnabled|bookingNotificationPreference/,
      `${fn.name} delivers to the customer (${customer}) and must not be gated on the owner switch`);
  }
}

const registration = functions.find(fn => fn.name === 'nexora-registration-otp').source;
assert.match(registration,/createRegistrationRequestHandler/,'registration sender uses its dedicated request boundary');
const registrationRequest=readFileSync('supabase/functions/_shared/openwaRegistrationRequest.ts','utf8');
assert.match(registrationRequest,/body\.consent!==true/,'registration OTP must have affirmative consent');
assert.match(registrationRequest,/deps\.eligible\(subject,phone\)/,'registration OTP checks new customer eligibility');
const hub = functions.find(fn => fn.name === 'salon-wa-hub').source;
assert.match(hub, /if \(j\.event === "summary"\) \{[^}]*resolveOwnerBookingAlerts\(preferenceStore, owner\)/,
  'check the device preference only for the daily booking count');
assert.match(hub, /!c\?\.consent_at[\s\S]*c\.stopped/, 'every recipient needs permission');

// A customer receipt must be triggered by the customer's phone, never the owner's.
const webhook = functions.find((fn) => fn.name === 'nexora-whatsapp-webhook').source;
assert.match(webhook, /recipient = digits\(booking\.payload\?\.clientPhone\)/,
  'the WhatsApp payment receipt stays addressed to the customer phone');
assert.doesNotMatch(webhook, /getUserById\((booking\.)?owner_id\)/,
  'the WhatsApp payment receipt never resolves the owner as a recipient');

/* ------------------------------------------------------------------ */
/* 4. The browser and the Edge layer agree on the key                 */
/* ------------------------------------------------------------------ */
const browser = readFileSync('src/lib/notificationPreferences.ts', 'utf8');
assert.match(browser, /booking_notifications_enabled/, 'the browser writes the documented key');
assert.match(browser, /booking_notifications_enabled'\s*;/, 'the browser metadata key is a single constant');
assert.match(guard, /BOOKING_NOTIFICATION_METADATA_KEY\s*=\s*'booking_notifications_enabled'/, 'the Edge guard pins the same key');

// Only an explicit OFF silences; the UI copy says the same thing.
assert.match(browser, /NOTIFICATION_SYNC_ERROR_MESSAGE/, 'the browser still reports the account mirror failure');
assert.match(readFileSync('src/components/NotificationSwitch.tsx', 'utf8'), /role="switch"/, 'the switch stays the primary control');

console.log('PASS: booking/payment alert consumers — the owner preference is enforced through one shared guard, '
  + 'customer-facing senders are documented as out of scope, and the browser writes the same account key.');
