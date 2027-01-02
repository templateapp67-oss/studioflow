import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(path, 'utf8');
const button = read('src/components/loaders/NexoraLoaders.tsx');
const css = read('src/components/loaders/NexoraLoaders.css');
const auth = read('src/components/AuthPage.tsx');
const demo = read('src/components/nexora-pricing/DemoProvider.tsx');
const billing = read('src/components/OwnerPlanBilling.tsx');
const booking = read('src/components/BookingModal.tsx');
const homepage = read('src/components/PublicHomepage.tsx');
const productHero = read('src/components/nexora-landing/sections/HeroSection.tsx');

for (const state of ['idle', 'loading', 'success', 'error']) {
  assert.ok(button.includes(`"${state}"`), `async button must model ${state}`);
}
assert.match(button, /disabled=\{disabled \|\| loading\}/);
assert.match(button, /aria-busy=\{loading/);
assert.match(button, /nx-async-action-button__content/);
assert.match(button, /nx-async-action-button__overlay/);
const actionButton = button.slice(button.indexOf('export function AsyncActionButton('), button.indexOf('export function SmartFullScreenLoader'));
assert.ok(actionButton.includes('status = "idle"') && actionButton.includes('status === "loading"') && actionButton.includes('status === "success"'));
assert.doesNotMatch(actionButton, /setTimeout|setInterval|aria-valuenow|progressPercent/i);
assert.match(css, /nx-async-action-button__overlay/);
assert.match(css, /prefers-reduced-motion:reduce/);

// A "Create My Salon Website" CTA is navigation to the actual auth flow; it
// must remain a real link rather than being falsely treated as an API request.
assert.match(homepage, /Create My Salon Website/);
assert.match(productHero, /primaryHref \?\? cta\.signup/);

// Walkthrough lead: only a verified primary/fallback lead result marks success.
assert.match(demo, /submitInFlightRef\.current/);
assert.match(demo, /await submitLandingLead\(/);
assert.match(demo, /isLeadSubmissionSuccess\(outcome\)/);
assert.match(demo, /setSubmitted\(true\)/);
assert.match(demo, /setSubmissionError\(true\)/);
assert.match(demo, /lead\.name/);

// Auth: native form validation remains in place and email/Google submit paths
// take an immediate ref lock before awaiting any auth network operation.
assert.match(auth, /<form[\s\S]*?onSubmit=\{submit\}/);
assert.match(auth, /submitInFlightRef\.current = true/);
assert.match(auth, /googleInFlightRef\.current = true/);
assert.match(auth, /if \(ownerSignup && !await validateOwnerNames\(\)\) \{ setBusy\(false\); return; \}/);
assert.match(auth, /supabase\.auth\.(signUp|signInWithPassword)/);
assert.match(auth, /verificationError \? 'error'/);
assert.match(auth, /type="submit"/);
assert.match(auth, /required/);
assert.match(auth, /onInvalidCapture=/);

// Standard trial success must match the database RPC's explicit success flag.
assert.match(billing, /supabase\.rpc\('studioflow_activate_trial'/);
assert.match(billing, /trialResult\?\.success !== true/);
assert.match(billing, /trialActivationInFlightRef\.current/);
assert.match(billing, /trialStatus === 'error' \? 'alert'/);

// Other settings forms preserve their current values on error and offer retries.
assert.match(billing, /supabase\.rpc\('studioflow_save_billing_profile'/);
assert.match(billing, /profileSaveInFlightRef\.current/);
assert.match(billing, /Could not save renewal reminder settings/);
assert.match(billing, /reminderPreferenceInFlightRef\.current/);
assert.doesNotMatch(billing, /setReminderDraftEnabled\(reminderPreference === true\)/);

// Booking may only reach the confirmed state following the existing server result.
assert.match(booking, /bookingSubmitInFlightRef\.current = true/);
assert.match(booking, /const saved = zeroCouponFree \|\| prepared\.status === 'confirmed' \? prepared : await payBookingDeposit\(prepared\)/);
assert.match(booking, /saved\.status !== 'confirmed'/);
assert.match(booking, /setCurrentStep\('confirmed'\)/);
assert.match(booking, /bookingSubmitInFlightRef\.current = false/);

console.log('PASS NEXORA Task 07 async-action state, request locks, backend-confirmed success and payment safeguards.');
