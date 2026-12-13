import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(path, "utf8");
const subscription = read("supabase/functions/studioflow-subscriptions/index.ts");
const template = read("supabase/functions/_shared/subscriptionPaymentEmail.ts");
const sender = read("supabase/functions/_shared/resendEmail.ts");
const retry = read("supabase/functions/studioflow-email-retry/index.ts");
const migration = read("supabase/migrations/20261204152000_studioflow_subscription_payment_success_email.sql");
const receiptMigration = read("supabase/migrations/20261212183000_studioflow_subscription_payment_receipt_invoice_separation.sql");

assert.match(subscription, /data\?\.success === true/, "Only confirmed subscription activation can enqueue the success email");
assert.match(
  subscription,
  /get_subscription_invoice_email_document[\s\S]*?existingInvoice\?\.id[\s\S]*?reserve_subscription_invoice_number/,
  "Existing invoice is looked up before a new number is reserved",
);
assert.match(subscription, /EXISTING_INVOICE_DOCUMENT_INCOMPLETE/, "An incomplete existing invoice defers instead of issuing a duplicate");
assert.match(subscription, /claim_subscription_payment_success_email_job/, "Payment success is claimed in the durable email job");
assert.match(subscription, /const attemptedInvoice = invoiceAttempt \?\? await issueSubscriptionInvoiceIfEligible\(paymentId\)/, "Invoice issuance is attempted independently");
assert.match(subscription, /Subscription payment receipt continues without a tax invoice/, "Missing invoice does not block the payment receipt email");
assert.match(subscription, /invoiceStatus: taxInvoiceStatus/, "Receipt stores an independent tax-invoice status");
assert.match(subscription, /processSubscriptionPaymentSuccessEmail\(\s*paymentId,\s*invoice,\s*\)/, "Verified activation dispatches the durable job");
const processorStart = subscription.indexOf("async function processSubscriptionPaymentSuccessEmail(");
const processorEnd = subscription.indexOf("\n  async function issueSubscriptionCreditNoteIfEligible(", processorStart);
assert.ok(processorStart >= 0 && processorEnd > processorStart, "Single subscription receipt processor must be present");
const processor = subscription.slice(processorStart, processorEnd);
assert.match(processor, /const invoiceResult = invoiceAttempt \?\?[\s\S]*?issueSubscriptionInvoiceIfEligible\(paymentId\)/, "Retry prepares an invoice opportunistically before receipt delivery");
assert.match(processor, /if \(invoiceResult\.issued !== true\)[\s\S]*?Subscription payment receipt continues without a tax invoice/, "Invoice preparation failure is recorded but does not block the payment receipt");
assert.doesNotMatch(processor, /if \(invoiceResult\.issued !== true\)\s*\{[^}]*\breturn\b/, "An unissued invoice must not short-circuit the payment receipt");
assert.match(subscription, /processSubscriptionPaymentSuccessEmail\(\s*paymentId,\s*invoice,\s*\)/, "Verified activation dispatches the durable job");
assert.match(subscription, /eventKey: "subscription-payment-success\/" \+ paymentId/, "Email idempotency is keyed to the verified payment ID");
assert.match(subscription, /kind: "subscription_payment_success"/, "Email is classified as subscription payment success");
assert.match(subscription, /activationStatus: startsAtMs > Date\.now\(\) \? "scheduled" : "active"/, "Future-dated paid terms are described as scheduled");
assert.match(processor, /invoice\.invoice_type === "b2b"[\s\S]*?invoice\.invoice_type === "b2c"/, "Invoice type must be a persisted supported B2B/B2C value");
assert.match(processor, /invoiceType,\s*issuedAt/, "Only the validated invoice type enters the receipt template");
assert.match(subscription, /path: String\(invoice\.pdf_storage_path\)/, "Only the private invoice storage reference enters the outbox");
assert.match(subscription, /gross === Number\(context\.amount_paise\)/, "Invoice gross total must match captured payment value");
assert.match(subscription, /amounts\.reduce\(\(sum,value\)=>sum\+value,0\) === gross/, "GST components must reconcile to invoice total");
assert.match(subscription, /invoice\.pdf_storage_path === expectedPath/, "Invoice path is scoped to the verified owner and invoice");
assert.match(subscription, /invoiceGrossPaise !== Number\(context\.amount_paise\)/, "Invoice gross total must match captured payment value");
assert.match(processor, /amounts\.reduce\(\(sum, value\) => sum \+ value, 0\) === gross/, "GST components must reconcile to invoice total");
assert.match(processor, /invoice\.pdf_storage_path === expectedPath/, "Invoice path is scoped to the verified owner and invoice");
assert.match(subscription, /isTestMode \|\| !databaseSafe/, "TEST mode cannot send a live subscription email");

const templateText = template.toLowerCase();
for (const field of [
  "Thank you — your payment was successful",
  "Payment reference",
  "Razorpay order ID",
  "Your plan and validity",
  "Term duration",
  "Included features and benefits",
  "Plan quotas and limits",
  "Tax invoice status",
]) {
  assert.ok(templateText.includes(field.toLowerCase()), "Canonical success template includes " + field);
}
assert.match(sender, /TransactionalEmailAttachmentReference/, "Outbox stores private invoice references, not file bytes");
assert.match(sender, /loadTransactionalEmailAttachments\(db, input\.attachments\)/, "Initial send downloads PDF from private storage");
assert.match(sender, /Idempotency-Key/, "Resend calls use a stable idempotency key");
assert.match(retry, /loadTransactionalEmailAttachments\(db, payload\.attachments\)/, "Retries download private PDF before provider delivery");
assert.match(retry, /claim_subscription_payment_success_email_jobs/, "Retry worker drains subscription payment email jobs");
assert.match(migration, /'invoice_type',i\.invoice_type/, "Invoice document RPC returns the persisted invoice type");
assert.match(receiptMigration, /get_subscription_payment_receipt_context/, "Owner payment receipt RPC exists");
assert.match(receiptMigration, /e\.owner_id = v_actor/, "Receipt RPC derives identity from auth.uid()");
assert.match(receiptMigration, /at most one private tax invoice PDF/, "Outbox accepts payment receipts without an invoice PDF");
assert.match(template, /not_issued/, "Email distinguishes tax invoice not issued");
assert.match(template, /not_confirmed/, "Email distinguishes invoice status unconfirmed");
assert.match(template, /This payment receipt is not a tax invoice/, "Receipt is not mislabeled as statutory tax invoice");
assert.match(migration, /after insert on studioflow_commercial\.subscription_payment_events/i, "Payment capture atomically queues the email job");
assert.match(migration, /for update skip locked/i, "Concurrent workers claim distinct jobs");
assert.match(migration, /attempts<12/, "Automatic email attempts are bounded");
assert.match(migration, /interval '14 days'/, "Invoice preparation retry window is bounded");

const testPaymentStart = subscription.indexOf("async function recordVerifiedTestPayment");
const testPaymentEnd = subscription.indexOf("\n  async function processVerifiedRecurringCharge", testPaymentStart);
assert.ok(testPaymentStart >= 0 && testPaymentEnd > testPaymentStart, "TEST payment handler must be located");
const testPayment = subscription.slice(testPaymentStart, testPaymentEnd);
assert.doesNotMatch(
  testPayment,
  /subscriptionPaymentSuccessTemplate|processSubscriptionPaymentSuccessEmail|subscription_payment_success/,
  "TEST ledger never triggers the live subscription success email",
);

console.log("PASS: captured LIVE subscription sends a payment-idempotent receipt with independently verified tax-invoice status; TEST ledger remains isolated.");
