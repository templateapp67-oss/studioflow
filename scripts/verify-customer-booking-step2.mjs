import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const booking=readFileSync('src/components/customer/BookingFlow.tsx','utf8');
const layout=readFileSync('src/components/customer/zip-ui.css','utf8');
const branchSlots=readFileSync('supabase/migrations/20261114115141_studioflow_branch_android_slots.sql','utf8');

for(const required of [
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

assert.match(layout, /\.cr-time-slot-dialog[^{]*\{[^}]*display:flex/s, 'time-slot modal must use a flex-column container');
assert.match(layout, /\.cr-time-slot-dialog>\.cr-dialog-content\{[^}]*min-height:0/s, 'modal body must be a bounded scroll container');
assert.match(layout, /\.cr-time-slot-dialog>\.cr-dialog-content::-webkit-scrollbar\{[^}]*display:none/s, 'the internal scrollbar artifact must be hidden without disabling scroll');
assert.match(layout, /\.cr-time-slot-dialog \.cr-fast-date-more>input\{[^}]*position:static/s, 'the date picker input must remain visible, not opacity-overlayed');
assert.match(branchSlots, /sum\(greatest\(1,coalesce\(nullif\(s->>'durationMinutes'/, 'server RPC must derive combined duration from selected published service IDs');
assert.match(branchSlots, /slot\+total_minutes\*interval '1 minute'/, 'the computed duration must constrain available slot end time');

const run=spawnSync(process.execPath,['--import','tsx','scripts/verify-customer-booking-step2.tsx'],{stdio:'inherit',encoding:'utf8',timeout:120000});
assert.ifError(run.error);
assert.equal(run.status,0,'Customer booking Step 2 rendered regression test must pass');
console.log('PASS: customer booking Step 2 source, CSS, duration and rendered regression checks.');
