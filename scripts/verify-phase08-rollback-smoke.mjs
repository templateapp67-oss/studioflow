// Offline counterpart of the rollback-only production smoke transaction.
// Production Auth has additional columns; the minimal offline Auth fixture
// keeps this test focused on the actual assembled booking/lifecycle schema.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createOfflineMigratedDb} from './lib/offline-migrated-db.mjs';

const {db} = await createOfflineMigratedDb();
const sql = readFileSync('scripts/lib/phase08-live-db-smoke.sql', 'utf8')
  .replace('insert into auth.users(id,email,aud,role,is_sso_user,is_anonymous)', 'insert into auth.users(id,email)')
  .replace(
    "(v_owner,'phase08-smoke-owner-' || v_owner || '@example.invalid','authenticated','authenticated',false,false),\n    (v_customer,'phase08-smoke-customer-' || v_customer || '@example.invalid','authenticated','authenticated',false,false)",
    "(v_owner,'phase08-smoke-owner-' || v_owner || '@example.invalid'),\n    (v_customer,'phase08-smoke-customer-' || v_customer || '@example.invalid')",
  );
let message = '';
try {
  await db.exec(sql);
} catch (error) {
  message = String(error?.message || error);
}
const match = message.match(/PHASE08_SMOKE_RESULT=(\{[^\r\n]+\})/);
assert(match, `Rollback smoke did not return its result.\n${message}`);
const result = JSON.parse(match[1]);
assert.deepEqual(result['revision progression'], [1, 2]);
for (const key of ['referencePreserved', 'oldPassRejected', 'newPassIssued', 'rescheduleHistory',
  'cancellationHistory', 'refundRetained', 'reminderSuperseded', 'replacementReminderQueued',
  'pushRevisionBound', 'transactionRolledBack']) assert.equal(result[key], true, key);
assert.equal(result.providerRequests, 0);

// PGlite keeps the failed transaction open until an explicit rollback; the
// production CLI instead closes the connection, which performs the rollback.
await db.exec('rollback');
const counts = await db.query(`select
  (select count(*)::int from auth.users where email like 'phase08-smoke-%@example.invalid') auth,
  (select count(*)::int from public.studioflow_bookings where id=$1) booking,
  (select count(*)::int from public.studioflow_transactional_email_outbox where booking_id=$1) outbox,
  (select count(*)::int from nexora_push_private.outbox where source_id=$1) push,
  (select count(*)::int from public.studioflow_payment_orders where booking_id=$1) payments,
  (select count(*)::int from public.studioflow_booking_lifecycle_deliveries where booking_id=$1) lifecycle`,
  [result.bookingId]);
assert.deepEqual(counts.rows[0], {auth: 0, booking: 0, outbox: 0, push: 0, payments: 0, lifecycle: 0});
await db.close();
console.log('PASS: rollback-only synthetic smoke covers current reminder cancellation, revision/pass replacement, lifecycle/refund retention and leaves zero fixtures or provider requests.');
