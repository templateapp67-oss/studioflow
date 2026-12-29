import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const booking=readFileSync('src/components/customer/BookingFlow.tsx','utf8');
const layout=readFileSync('src/components/customer/zip-ui.css','utf8');
const branchSlots=readFileSync('supabase/migrations/20261114115141_studioflow_branch_android_slots.sql','utf8');
const browser=readFileSync('scripts/verify-booking-preview-browser.mjs','utf8');

for(const required of [
  'cr-booking-flow-dialog',
  'cr-time-slot-dialog',
  'Choose appointment date',
  'Choose another appointment date',
  'No slots available for this date/stylist.',
  'Retry availability',
  'Find next available date',
  'Use Any available professional',
  'Back to Services',
  'slotQueryPending',
  'invalidStylistSelection',
]) assert.ok(booking.includes(required), 'Booking Step 2 is missing required UI/state contract: '+required);

assert.ok(!booking.includes('StarBorderWrap'), 'booking modal actions must remain native buttons; animated canvas wrappers can intercept clicks and distort footer geometry');
assert.match(layout, /\.cr-time-slot-dialog \.cr-step2-footer-actions>\.cr-primary\{flex:1 1 58%/s, 'native Continue button must occupy the flexible footer column');
assert.match(layout, /\.cr-time-slot-dialog[^{]*\{[^}]*display:flex/s, 'time-slot modal must use a flex-column container');
assert.match(layout, /\.cr-time-slot-dialog>\.cr-dialog-content\{[^}]*min-height:0/s, 'modal body must be a bounded scroll container');
assert.match(layout, /\.cr-time-slot-dialog>\.cr-dialog-content::-webkit-scrollbar\{[^}]*display:none/s, 'the internal scrollbar artifact must be hidden without disabling scroll');
assert.match(layout, /\.cr-time-slot-dialog \.cr-fast-date-more>input\{[^}]*position:static/s, 'the date picker input must remain visible, not opacity-overlayed');
assert.match(layout, /\.cr-zip-ui \.cr-booking-dialog\.cr-booking-flow-dialog\{[^}]*display:flex!important/s, 'high-specificity booking layout must override legacy :has(progress) rules');
assert.match(layout, /\.cr-zip-ui \.cr-booking-dialog\.cr-booking-flow-dialog>\.cr-dialog-content\{[^}]*flex:1 1 0px!important/s, 'modal body must shrink into the bounded scroll area');
assert.match(layout, /\.cr-zip-ui \.cr-booking-dialog\.cr-booking-flow-dialog>\.cr-dialog-footer\{/s, 'footer must remain a sibling of the scroll body');
assert.match(layout, /\.cr-booking-dialog\.cr-booking-flow-dialog\{[^}]*display:flex!important/s, 'shared modal layout must apply independently of salon-template wrapper classes');
assert.match(layout, /\.cr-booking-dialog\.cr-booking-flow-dialog>\.cr-dialog-content\{[^}]*visibility:visible!important/s, 'shared scroll body must not remain hidden by inherited template animation/visibility state');
assert.match(layout, /\.cr-booking-dialog\.cr-booking-flow-dialog>\.cr-dialog-content>\.cr-selection-panel\{[^}]*opacity:1!important/s, 'active services/time-slot panel must be visibly rendered');
assert.match(layout, /\.cr-booking-dialog\.cr-booking-flow-dialog \.cr-service\{[^}]*opacity:1!important/s, 'service cards must not inherit a stuck invisible animation state');
assert.match(layout, /\.cr-booking-dialog\.cr-booking-flow-dialog \.cr-service>button\{[^}]*min-height:40px/s, 'service Add actions must remain visible and tappable');

assert.match(branchSlots, /sum\(greatest\(1,coalesce\(nullif\(s->>'durationMinutes'/, 'server RPC must derive combined duration from selected published service IDs');
assert.match(branchSlots, /slot\+total_minutes\*interval '1 minute'/, 'the computed duration must constrain available slot end time');

assert.ok(browser.includes("body.p_slug === (jaipur ? jaipurSalon.slug : fixtureSalon.slug)"), 'slot and specialist fixtures must match both the synthetic directory salon and Jaipur salon; a Jaipur-only matcher leaves the initial 11:00 AM booking flow without availability');
assert.ok(!browser.includes('body.p_slug === jaipurSalon.slug &&'), 'booking RPC fixtures must not reject the initial synthetic salon slug');

assert.ok(browser.includes("const otherDatePicker = modal.getByLabel('Choose another appointment date')"),
  'desktop/mobile browser verification must exercise the visible date picker');
assert.ok(browser.includes("const backToServices = modal.getByRole('button', { name: 'Back to Services', exact: true });"),
  'desktop/mobile browser verification must exercise Back to Services');
assert.ok(browser.includes("No slots available for this date/stylist."), 'browser test must cover the explicit zero-slot state');
assert.ok(browser.includes("Use Any available professional"), 'browser test must cover the professional fallback');
assert.ok(browser.includes("Find next available date"), 'browser test must cover next-date recovery');
assert.ok(browser.includes("const continueButton = modal.getByRole('button', { name: 'Continue →' });"),
  'desktop/mobile browser verification must validate and continue through the selected slot');
assert.ok(browser.includes("layout.footerBottom <= layout.viewportHeight + 1"),
  'browser verification must prove the footer remains inside the viewport');
console.log('PASS: customer booking Step 2 source, CSS, duration, and exact-commit browser regression contracts.');
