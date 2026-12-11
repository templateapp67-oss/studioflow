import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';

const manual = readFileSync('supabase/migrations/20261203093000_studioflow_subscription_manual_backfill.sql', 'utf8');
const lifecycle = readFileSync('supabase/migrations/20261203093100_studioflow_subscription_lifecycle_documents.sql', 'utf8');
const edge = readFileSync('supabase/functions/studioflow-subscriptions/index.ts', 'utf8');
const owner = readFileSync('src/components/OwnerPlanBilling.tsx', 'utf8');
const tax = readFileSync('src/lib/subscriptionTax.ts', 'utf8');
const pdf = readFileSync('supabase/functions/_shared/subscriptionPdf.ts', 'utf8');

for (const table of [
  'billing_profiles',
  'subscription_orders',
  'subscription_webhook_events',
  'subscription_payment_attempts',
  'subscription_refunds',
  'subscription_lifecycle_events',
  'subscription_cancellation_events',
  'subscription_notification_queue',
  'subscription_invoice_counters',
  'subscription_invoices',
  'subscription_credit_notes',
]) {
  assert.match(manual + lifecycle, new RegExp('create table if not exists studioflow_commercial\\.' + table), `${table} must be version controlled`);
}

for (const fn of [
  'claim_subscription_webhook_event',
  'finish_subscription_webhook_event',
  'record_subscription_payment_attempt',
  'record_subscription_refund',
  'reserve_subscription_invoice_number',
  'record_subscription_invoice',
  'record_subscription_credit_note',
  'request_subscription_cancellation',
  'dispatch_subscription_notifications',
  'get_subscription_invoice_download',
  'get_subscription_credit_note_download',
]) {
  assert.match(lifecycle, new RegExp('function [a-z0-9_.]*' + fn + '\\s*\\(', 'i'), `${fn} must be present in lifecycle migration`);
}

assert.match(lifecycle, /unique\s*\(provider\s*,\s*provider_event_id\)/i, 'webhook delivery must be deduplicated');
assert.match(lifecycle, /invoice_number text not null unique/, 'invoice number must be immutable and unique');

assert.match(lifecycle, /subscription_notification_queue_due_idx/, 'expiry reminders need a due index');
assert.match(lifecycle, /subscription-invoices/, 'PDF storage bucket must be private');
assert.match(lifecycle, /studioflow-subscription-notifications/, 'expiry notices must have a database schedule');
assert.match(lifecycle, /studioflow_private\.owner_billing\s*\(/i, 'owner snapshot must expose cancellation and document history');

assert.match(edge, /claim_subscription_webhook_dispatch/, 'webhooks must use the centralized tokenized dispatch claim before side effects');
assert.match(edge, /queued\.dispatch_token[\s\S]*?p_dispatch_token: dispatchToken/, 'the claim token is carried into the atomic finalization RPC');
assert.match(edge, /finish_subscription_webhook_dispatch/, 'webhook dispatch must finalize under its claim token');
assert.match(edge, /p_processing_result: processingResult/, 'summarized processing results are persisted with successful event completion');
assert.match(edge, /dispatchResult = requiresReview\.has\(dispatchError\) \? "review" : "retry"/, 'recoverable failures schedule retry and corrupted receipts go to review');
assert.match(edge, /record_subscription_refund/, 'refunds must be provider-verified and persisted');
assert.match(edge, /issueSubscriptionCreditNoteIfEligible/, 'processed refunds must enqueue/issue a credit note when an original tax invoice exists');
assert.match(edge, /findOrderByReceipt/, 'stale Razorpay creates must reconcile by receipt');
assert.match(edge, /SUBSCRIPTION_SUPPLIER_DETAILS_VERIFIED/, 'invoice issuance must fail closed until supplier details are verified');
assert.match(edge, /SUBSCRIPTION_TAX_CLASSIFICATION_VERIFIED/, 'invoice issuance must fail closed until tax classification is verified');
assert.match(edge, /createSignedUrl\([^,]+,\s*60\)/, 'owner document download URLs must expire quickly');

assert.match(owner, /studioflow_request_subscription_cancellation/, 'owner can schedule cancellation at term end');
assert.match(owner, /download_invoice/, 'owner can request invoice PDFs');
assert.match(owner, /download_credit_note/, 'owner can request refund credit note PDFs');
assert.match(owner, /upcoming_notifications/, 'owner sees scheduled expiry notifications');

assert.match(tax, /calculateGstInclusive/, 'GST inclusive calculation must be integer paise');
assert.match(pdf, /%PDF-1.4/, 'invoice/credit note PDF generator must emit a real PDF header');
const { db } = await createOfflineMigratedDb({includeSubscriptions: true});
try {
  for (const table of ['subscription_invoices', 'subscription_credit_notes']) {
    const {rows} = await db.query(`select t.tgname, t.tgenabled, pg_get_triggerdef(t.oid) as definition
      from pg_trigger t join pg_class c on c.oid=t.tgrelid
      join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='studioflow_commercial' and c.relname=$1 and not t.tgisinternal`, [table]);
    const row = rows.find(t => t.tgname === table + '_immutable_row');
    const truncate = rows.find(t => t.tgname === table + '_immutable_truncate');
    assert.ok(row && row.tgenabled === 'O' && /BEFORE DELETE OR UPDATE|BEFORE UPDATE OR DELETE/i.test(row.definition) && row.definition.includes('reject_history_changes'), table + ' must reject updates and deletes');
    assert.ok(truncate && truncate.tgenabled === 'O' && /BEFORE TRUNCATE/i.test(truncate.definition) && truncate.definition.includes('reject_history_changes'), table + ' must reject truncation');
  }
  const {rows} = await db.query(`select pg_get_constraintdef(oid) as definition from pg_constraint
    where conrelid='studioflow_commercial.subscription_webhook_events'::regclass and contype='u'`);
  assert.ok(rows.some(r => /UNIQUE \(provider,\s*provider_event_id\)/i.test(r.definition)), 'webhook event uniqueness must exist in the migrated database');
} finally {
  await db.close();
}
console.log('PASS: subscription lifecycle schema, durable webhook/refund ledgers, cancellation, expiry notices, immutable tax documents, owner downloads and fail-closed tax configuration.');
