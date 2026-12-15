import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const billing = await readFile(new URL('../src/components/OwnerPlanBilling.tsx', import.meta.url), 'utf8');
const inbox = await readFile(new URL('../src/components/BookingNotificationInbox.tsx', import.meta.url), 'utf8');
const paymentWorker = await readFile(new URL('../supabase/functions/studioflow-payments/index.ts', import.meta.url), 'utf8');
const whatsapp = await readFile(new URL('../supabase/functions/nexora-whatsapp-webhook/index.ts', import.meta.url), 'utf8');
const migration = await readFile(new URL('../supabase/migrations/20261214160000_studioflow_subscription_payment_in_app_notification.sql', import.meta.url), 'utf8');

// Sharing is explicit, contains no private identifiers or invoice URLs, and
// provides a copy/print fallback when WhatsApp cannot be opened.
const share = billing.slice(billing.indexOf('const sharePaymentReceipt'), billing.indexOf('const printPaymentReceipt'));
assert.match(share, /window\.open\(/);
assert.match(share, /setShareFallbackText\(message\)/);
assert.match(share, /private receipt or tax invoice, sign in/);
for (const privateField of ['paymentReceipt.payment_id', 'paymentReceipt.order_id', 'invoice_number', 'pdf_storage_path']) {
  assert.ok(!share.includes(privateField), `share summary must omit ${privateField}`);
}
assert.match(billing, /Copy share summary/);
assert.match(billing, /Print \/ Save as PDF/);

// Durable transactional capture event -> owner-scoped inbox, deduplicated by
// provider payment reference; no optional renewal queue is repurposed.
assert.match(migration, /new\.provider = 'razorpay' and new\.entry_kind = 'capture'/);
assert.match(migration, /'subscription_payment_confirmed'/);
assert.match(migration, /'subscription-payment:' \|\| new\.provider \|\| ':' \|\| new\.provider_reference/);
assert.match(migration, /on conflict \(owner_id, dedupe_key\).*do nothing/s);
assert.match(migration, /after insert on studioflow_commercial\.subscription_payment_events/);

// Existing inbox remains owner-filtered, Realtime-backed, and has focus/poll
// refresh fallback; provider acceptance remains distinct from delivery.
assert.match(inbox, /\.eq\('owner_id', userId\)/);
assert.match(inbox, /postgres_changes/);
assert.match(inbox, /setInterval\(onFocus, 60_000\)/);
assert.match(paymentWorker, /studioflow_claim_whatsapp_payment_receipts/);
assert.match(paymentWorker, /status='accepted'/);
assert.match(paymentWorker, /status='review'/);
assert.match(whatsapp, /customer_service_window_closed/);
assert.match(whatsapp, /flow_state\?\.optOut === true/);
assert.match(whatsapp, /connection_status', 'connected'/);

console.log('Section 06 source contract checks passed. Provider configuration and delivery are not tested by this verifier.');
