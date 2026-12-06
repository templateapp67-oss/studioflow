import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(path, "utf8");
const subscription = read("supabase/functions/studioflow-subscriptions/index.ts");
const template = read("supabase/functions/_shared/subscriptionPaymentEmail.ts");
const resend = read("supabase/functions/_shared/resendEmail.ts");
const retry = read("supabase/functions/studioflow-email-retry/index.ts");
const migration = read("supabase/migrations/20261204110000_studioflow_subscription_success_email.sql");
const migration = read("supabase/migrations/20261204151000_studioflow_subscription_success_email.sql");

assert.match(subscription, /get_subscription_invoice_for_payment[\s\S]*?existingInvoice\?\.id[\s\S]*?reserve_subscription_invoice_number/);
assert.match(subscription, /SUBSCRIPTION_INVOICE_PENDING[\s\S]*?sendSubscriptionPaymentSuccessEmail/);
assert.match(subscription, /subscription-payment-success:/);
assert.match(subscription, /kind: "subscription_payment_success"/);
assert.match(subscription, /bucket: "subscription-invoices"/);
assert.match(subscription, /path: String\(invoiceDocument\.path\)/);

assert.match(template, /Thank you — your payment was successful/);
assert.match(template, /Payment reference/);
assert.match(template, /Razorpay order ID/);
assert.match(template, /Amount paid/);
assert.match(template, /Valid from/);
assert.match(template, /Valid until \/ renewal date/);
assert.match(template, /Term duration/);
assert.match(template, /Included features and benefits/);
assert.match(template, /Plan quotas and limits/);
assert.match(template, /Invoice summary/);
assert.match(template, /scheduled to begin/);
assert.match(subscription, /activationStatus = termStartsAt > Date\.now\(\) \? "scheduled" : "active"/);
assert.match(subscription, /activationStatus,/);

assert.match(resend, /loadTransactionalEmailAttachments/);
assert.match(resend, /Idempotency-Key/);
assert.match(resend, /subscription_payment_success/);
assert.match(resend, /accepted: true/);
assert.match(retry, /loadTransactionalEmailAttachments/);
assert.match(retry, /subscription_invoice_attachment_missing/);
assert.match(retry, /attachments/);
assert.match(migration, /studioflow_transactional_email_outbox_kind_check/);
assert.match(migration, /subscription_payment_success/);
assert.match(migration, /'starts_at', t\.starts_at/);
assert.match(migration, /'ends_at', t\.ends_at/);
assert.match(migration, /'entitlements', p\.entitlements/);

const testPaymentStart = subscription.indexOf("async function recordVerifiedTestPayment");
const testPaymentEnd = subscription.indexOf("\n  try {", testPaymentStart);
assert.ok(testPaymentStart >= 0 && testPaymentEnd > testPaymentStart, "TEST payment handler must be located");
const testPayment = subscription.slice(testPaymentStart, testPaymentEnd);
assert.doesNotMatch(testPayment, /subscriptionPaymentSuccessTemplate|sendSubscriptionPaymentSuccessEmail|subscription_payment_success/);

console.log("PASS: live captured subscription sends one invoice-attached success email; TEST ledger remains isolated.");
