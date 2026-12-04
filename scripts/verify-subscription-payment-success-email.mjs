import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const main = read("supabase/functions/studioflow-subscriptions/index.ts");
const sender = read("supabase/functions/_shared/resendEmail.ts");
const retry = read("supabase/functions/studioflow-email-retry/index.ts");
const migration = read("supabase/migrations/20261204120000_studioflow_subscription_payment_success_email.sql");
const tests = read("supabase/functions/_shared/resendEmail.test.ts");
const docs = read("docs/RESEND_TRANSACTIONAL_EMAIL_SETUP.md");

assert.match(main, /data\?\.success === true/, "Only confirmed activation sends this email");
assert.match(main, /claim_subscription_payment_success_email_job/, "Payment activation claims the durable email job");
assert.match(main, /subscription-payment-success\/" \+ paymentId/, "Email key is unique per payment reference");
assert.match(main, /get_subscription_payment_success_email_context/, "Payment and plan data comes from the server snapshot");
assert.match(main, /get_subscription_invoice_email_document/, "Invoice metadata comes from the server");
assert.match(main, /pdf_sha256/, "PDF attachment integrity is checked");
assert.match(main, /environment !== "live"/, "Test invoices are not sent as live receipts");
assert.match(main, /isTestMode \|\| !databaseSafe/, "TEST mode is excluded");
assert.match(main, /EMAIL_RETRY_WORKER_TOKEN/, "Internal retry dispatch requires the worker token");
for (const field of ["Payment reference", "Razorpay order ID", "Term duration", "Included features and benefits", "GST invoice"]) {
  assert.ok(sender.includes(field), "Email template must include " + field);
}
assert.match(sender, /attachments\?: Array/, "Sender accepts invoice attachments");
assert.match(sender, /attachments: input\.attachments/, "Initial Resend request attaches the PDF");
assert.match(sender, /Idempotency-Key/, "Resend request uses a stable idempotency key");
assert.match(sender, /concurrent_idempotent_requests/, "Concurrent Resend conflicts are retryable");
assert.match(sender, /subscription_payment_success/, "Outbox accepts the subscription email kind");
assert.match(retry, /payload\.attachments/, "Retry preserves the stored PDF attachment");
assert.match(retry, /claim_subscription_payment_success_email_jobs/, "Retry worker drains payment email jobs");
assert.match(retry, /functions\/v1\/studioflow-subscriptions/, "Worker calls the protected billing retry action");
assert.match(migration, /payment_id text not null unique/, "One durable queue item per payment ID");
assert.match(migration, /after insert on studioflow_commercial\.subscription_payment_events/i, "Queue insert is atomic with payment capture");
assert.match(migration, /for update skip locked/i, "Worker claims are concurrency-safe");
assert.match(migration, /attempts<12/, "Retry attempts are bounded");
assert.match(migration, /14 days/, "Old jobs stop retrying");
assert.match(tests, /subscription payment success email contains activation/, "Deno test covers the success template");
const tick = String.fromCharCode(96);
assert.ok(docs.includes("no active " + tick + "studioflow-email-retry" + tick + " cron job"), "Runbook discloses the missing live schedule");
console.log("PASS subscription payment-success email contract.");
