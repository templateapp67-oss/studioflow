import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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

assert.match(edge, /enqueue_subscription_webhook[\s\S]+webhookResponse\(\{ status: "ok" \}, 200\)/,
  'webhooks must persist the event before acknowledgement');
assert.match(edge, /claim_subscription_webhook_queue[\s\S]+processWebhookEvent[\s\S]+finish_subscription_webhook_queue/,
  'worker must claim before side effects and finalize with the claim token');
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
  await db.exec("alter table public.profiles add column if not exists email text, add column if not exists user_id uuid");
  for (const migration of [
    '20261127140000_studioflow_resend_transactional_email.sql',
    '20261204070000_studioflow_subscription_test_checkout_ledger.sql',
    '20261204152000_studioflow_subscription_payment_success_email.sql',
    '20261211112544_studioflow_subscription_webhook_queue.sql',
  ]) {
    await db.exec(readFileSync('supabase/migrations/' + migration, 'utf8'));
  }
  const ownerId = 'ae4d2bfa-ffce-41cf-998e-a144580ae4df';
  await db.query("insert into auth.users(id,email) values ($1,'subscription-fixture@example.test')", [ownerId]);
  await db.query('insert into public.studioflow_accounts(user_id) values ($1) on conflict do nothing', [ownerId]);
  const addOrder = async (providerOrder) => {
    const { rows: [order] } = await db.query(`
      insert into studioflow_commercial.subscription_orders
        (owner_id, plan_version_id, policy_version_id, request_key, amount_paise,
         provider_order_id, status, billing_snapshot)
      select $1, p.id, v.id, gen_random_uuid(), p.price_paise, $2, 'pending', '{}'
      from studioflow_commercial.plan_versions p
      cross join lateral (select id from studioflow_commercial.policy_versions order by version desc limit 1) v
      where p.plan_key='standard' and p.billing_period='days_30' order by p.version desc limit 1
      returning amount_paise
    `, [ownerId, providerOrder]);
    return Number(order.amount_paise);
  };
  const paymentAmount = await addOrder('order_queueFixture');
  const activate = async (orderId, paymentId, amount) => (await db.query(
    "select public.studioflow_activate_paid_subscription($1,$2,$3,'INR') as outcome",
    [orderId, paymentId, amount],
  )).rows[0].outcome;
  const eventTypes = ['payment.captured', 'order.paid'];
  for (const type of eventTypes) {
    const raw = JSON.stringify({ event: type, payload: {} });
    const id = type.replace('.', '_');
    await db.query(
      'select public.enqueue_subscription_webhook(false,$1,$2,$3,$4,$5)',
      [id, type, createHash('sha256').update(raw).digest('hex'), raw, 'pay_queueFixture'],
    );
  }
  let initialTerm;
  for (let i = 0; i < eventTypes.length; i++) {
    const { rows: [{ job }] } = await db.query('select public.claim_subscription_webhook_queue(false) as job');
    assert.ok(job);
    const outcome = await activate('order_queueFixture', 'pay_queueFixture', paymentAmount);
    if (initialTerm) {
      assert.equal(outcome.duplicate, true);
      assert.equal(outcome.term_id, initialTerm.term_id);
    } else {
      assert.equal(outcome.success, true);
      initialTerm = outcome;
    }
    await db.query("select public.finish_subscription_webhook_queue(false,$1,$2,'processed',null)", [job.id, job.token]);
  }
  const renewalAmount = await addOrder('order_queueRenewal');
  await assert.rejects(activate('order_queueRenewal', 'pay_queueFixture', renewalAmount), /PAYMENT_ALREADY_USED/);
  const renewal = await activate('order_queueRenewal', 'pay_queueRenewal', renewalAmount);
  assert.equal(renewal.status, 'scheduled');
  assert.equal(renewal.starts_at, initialTerm.ends_at);
  const { rows: [counts] } = await db.query(`
    select (select count(*)::int from studioflow_commercial.workspace_terms where owner_id=$1) as terms,
           (select count(*)::int from studioflow_commercial.subscription_payment_events where owner_id=$1) as captures,
           (select count(*)::int from public.studioflow_subscription_payment_success_email_jobs where owner_id=$1) as email_jobs
  `, [ownerId]);
  assert.deepEqual(counts, { terms: 2, captures: 2, email_jobs: 2 });
  const { rows: [{ id: captureId }] } = await db.query(
    "select id from studioflow_commercial.subscription_payment_events where provider_reference='pay_queueFixture'",
  );
  const taxable = Math.round(paymentAmount * 10_000 / 11_800);
  const cgst = Math.floor((paymentAmount - taxable) / 2);
  const sgst = paymentAmount - taxable - cgst;
  const recordInvoice = async (invoiceNumber) => (await db.query(`
    select public.record_subscription_invoice($1,$2,$3,$4,'b2c','live','{}','{}','{}',
      '998314','08','intra_state',1800,$5,$6,$7,0,$8,$9,$10) as invoice
  `, [invoiceNumber, ownerId, initialTerm.term_id, captureId, taxable, cgst, sgst,
    paymentAmount, 'fixture-private-invoice.pdf', 'a'.repeat(64)])).rows[0].invoice;
  const invoice = await recordInvoice('NEXORA/2026-27/000001');
  assert.ok(invoice.id);
  await assert.rejects(recordInvoice('NEXORA/2026-27/000002'), /duplicate key/);

  const recordRefund = async (status) => (await db.query(
    "select public.record_subscription_refund('rfnd_queueFixture','pay_queueFixture',1180,$1,null) as refund",
    [status],
  )).rows[0].refund;
  const refund = await recordRefund('processed');
  const staleRefund = await recordRefund('created');
  assert.equal(staleRefund.status, 'processed');
  assert.equal(staleRefund.id, refund.id);
  const { rows: [{ number: creditNumber }] } = await db.query(
    "select public.reserve_subscription_invoice_number('NEXORA-CN','2026-27') as number",
  );
  assert.equal(creditNumber, 'NEXORA-CN/2026-27/000001');
  const recordCredit = (number) => db.query(`
    select public.record_subscription_credit_note($1,$2,$3,'verified refund',
      1000,90,90,0,1180,'fixture-private-credit.pdf',$4) as credit
  `, [number, invoice.id, refund.id, 'b'.repeat(64)]);
  await recordCredit(creditNumber);
  assert.equal((await db.query('select public.find_subscription_credit_note($1) as number', [refund.id])).rows[0].number,
    creditNumber);
  await assert.rejects(recordCredit('NEXORA-CN/2026-27/000002'), /duplicate key/);


} finally {
  await db.close();
}
console.log('PASS: subscription lifecycle schema, durable webhook/refund ledgers, cancellation, expiry notices, immutable tax documents, verified capture deduplication, non-overlapping order renewal, one email job per payment, and duplicate invoice/credit-note rejection.');
