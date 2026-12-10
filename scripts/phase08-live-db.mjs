// Controlled synthetic production smoke test. The SQL transaction raises an
// intentional terminal exception after collecting its result, which rolls back
// every fixture and queued job before any worker or provider can observe it.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

function reportFatal(error) {
  const message = String(error?.stack || error?.message || error)
    .replace(/\bBearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/(SUPABASE_ACCESS_TOKEN|SUPABASE_DB_PASSWORD)(?:=|:)\s*\S+/gi, '$1=[redacted]');
  const escaped = message.slice(-3000).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  console.error(`::error title=Phase 08 live smoke diagnostic::${escaped}`);
  process.exitCode = 1;
}
process.on('uncaughtException', reportFatal);
process.on('unhandledRejection', reportFatal);

const projectRef = process.env.SUPABASE_PROJECT_REF;
assert.equal(projectRef, 'zilwgiuiygqqardzutxi', 'Refusing to smoke-test an unreviewed Supabase project.');
assert(process.env.SUPABASE_ACCESS_TOKEN, 'SUPABASE_ACCESS_TOKEN is required.');

const smoke = spawnSync('supabase', [
  'db', 'query', '--file=scripts/lib/phase08-live-db-smoke.sql',
  `--remote=${projectRef}`, '--yes', '--output=json',
], {encoding: 'utf8', env: process.env, maxBuffer: 10 * 1024 * 1024});
const output = `${smoke.stdout || ''}\n${smoke.stderr || ''}`;
const match = output.match(/PHASE08_SMOKE_RESULT=(\{[^\r\n]+\})/);
assert(match, `Synthetic smoke did not return its rollback result.\n${output}`);
assert(!output.includes('PHASE08_SMOKE_FAILURE'), output);
let result;
let resultJson = match[1];
const escapedQuote = String.fromCharCode(92, 34);
for (let attempt = 0; attempt < 3 && result === undefined; attempt += 1) {
  try { result = JSON.parse(resultJson); }
  catch { resultJson = resultJson.split(escapedQuote).join('"'); }
}
assert(result && typeof result === 'object', `Could not decode the smoke result from Supabase CLI output: ${match[1]}`);
assert.match(result.bookingId, /^[0-9a-f-]{36}$/i);
assert.equal(result.referencePreserved, true);
assert.equal(result.oldPassRejected, true);
assert.equal(result.newPassIssued, true);
assert.equal(result.rescheduleHistory, true);
assert.equal(result.cancellationHistory, true);
assert.equal(result.refundRetained, true);
assert.equal(result.reminderSuperseded, true);
assert.equal(result.replacementReminderQueued, true);
assert.equal(result.pushRevisionBound, true);
assert.equal(result.providerRequests, 0);
assert.equal(result.transactionRolledBack, true);

const bookingId = result.bookingId;
const cleanupSql = `select jsonb_build_object(
  'syntheticAuthRows',(select count(*)::int from auth.users where email like 'phase08-smoke-%@example.invalid'),
  'syntheticBookings',(select count(*)::int from public.studioflow_bookings where id='${bookingId}'::uuid),
  'syntheticWebsites',(select count(*)::int from public.studioflow_websites where slug like 'phase08-smoke-%'),
  'syntheticOutbox',(select count(*)::int from public.studioflow_transactional_email_outbox where booking_id='${bookingId}'::uuid or recipient_email like 'phase08-smoke-%@example.invalid'),
  'syntheticPush',(select count(*)::int from nexora_push_private.outbox where source_id='${bookingId}'::uuid),
  'syntheticPayments',(select count(*)::int from public.studioflow_payment_orders where booking_id='${bookingId}'::uuid),
  'syntheticLifecycle',(select count(*)::int from public.studioflow_booking_lifecycle_deliveries where booking_id='${bookingId}'::uuid)
) as result;`;
const cleanup = spawnSync('supabase', [
  'db', 'query', cleanupSql, `--remote=${projectRef}`, '--read-only', '--output=json',
], {encoding: 'utf8', env: process.env, maxBuffer: 10 * 1024 * 1024});
assert.equal(cleanup.status, 0, `${cleanup.stdout || ''}\n${cleanup.stderr || ''}`);
const cleanupParsed = JSON.parse(cleanup.stdout);
const cleanupRow = Array.isArray(cleanupParsed) ? cleanupParsed[0] : cleanupParsed;
const cleanupResult = cleanupRow?.result && typeof cleanupRow.result === 'object' ? cleanupRow.result : cleanupRow;
assert.deepEqual(cleanupResult, {
  syntheticAuthRows: 0, syntheticBookings: 0, syntheticWebsites: 0, syntheticOutbox: 0,
  syntheticPush: 0, syntheticPayments: 0, syntheticLifecycle: 0,
}, 'Synthetic production smoke fixtures must be fully rolled back.');

console.log('PASS: synthetic production transaction verified revision/pass replacement, owner/customer authorization, reschedule/cancellation history, refund retention, reminder/push supersession; all fixtures rolled back with zero provider requests.');
