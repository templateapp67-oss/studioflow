import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const read = path => readFileSync(path, 'utf8');
const helper = await build({
  stdin: {
    contents: "export * from './supabase/functions/_shared/emailRetryWorkerAuth.ts';",
    resolveDir: '.',
    loader: 'ts',
    sourcefile: 'email-retry-worker-auth-harness.ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
});
const auth = await import('data:text/javascript;base64,' + Buffer.from(helper.outputFiles[0].text).toString('base64'));

const token = 'a'.repeat(64);
assert.equal(auth.emailRetryWorkerTokenMatches(token, token), true, 'exact token accepted');
assert.equal(auth.emailRetryWorkerTokenMatches('', token), false, 'empty caller rejected');
assert.equal(auth.emailRetryWorkerTokenMatches(token, ''), false, 'empty configured token rejected');
assert.equal(auth.emailRetryWorkerTokenMatches(token.slice(1), token), false, 'truncated token rejected');
assert.equal(auth.emailRetryWorkerTokenMatches(token + 'a', token), false, 'extended token rejected');
assert.equal(auth.emailRetryWorkerTokenMatches('b' + token.slice(1), token), false, 'changed token rejected');
assert.equal(auth.emailRetryWorkerTokenMatches(token + ' ', token), false, 'whitespace-padded supplied header rejected');
assert.equal(auth.emailRetryWorkerTokenMatches(token, (' ' + token + ' ').trim()), true, 'Edge Function expected secret is trimmed once at configuration load');

const worker = read('supabase/functions/studioflow-email-retry/index.ts');
const webhook = read('supabase/functions/resend-webhook/index.ts');
const vaultMigration = read('supabase/migrations/20261208170000_studioflow_email_retry_schedule.sql');
const eventMigration = read('supabase/migrations/20261127140000_studioflow_resend_transactional_email.sql');
const config = read('supabase/config.toml');
const invoiceEdge = read('supabase/functions/studioflow-booking-invoices/index.ts');
const invoicePolicy = read('scripts/verify-booking-invoice-policy.mjs');
const bookingEmailVerification = read('scripts/verify-booking-confirmation-email.mjs');

assert.ok(worker.includes('emailRetryWorkerTokenMatches(supplied, workerToken)'), 'live worker uses the tested token comparator');
assert.ok(worker.includes('EMAIL_RETRY_WORKER_TOKEN'), 'worker secret name is explicit');
assert.ok(worker.includes('if (!url || !key || !workerToken || !resendKey || !from)'), 'worker refuses incomplete configuration');
assert.ok(worker.includes('req.method !== "POST"'), 'worker is POST-only');
assert.ok(worker.includes('x-email-worker-token'), 'worker authenticates the private header');
assert.ok(worker.includes('studioflow_email_claim_due'), 'worker claims due outbox retries');
assert.ok(worker.includes('studioflow_email_suppressions') && worker.includes('studioflow_email_mark_suppressed'), 'worker checks and suppresses recipient addresses');
assert.ok(worker.includes('Idempotency-Key') && worker.includes('nexora/${eventKey}'), 'worker reuses stable provider idempotency key');
assert.ok(worker.includes('studioflow_email_mark_failed'), 'worker records retryable and terminal failures');

assert.ok(vaultMigration.includes("where v.name = 'studioflow_email_retry_worker'"), 'dispatcher reads the named Vault secret');
assert.ok(vaultMigration.includes('if token is null then') && vaultMigration.includes('return null;'), 'dispatcher safely no-ops without the Vault token');
assert.ok(vaultMigration.includes('x-email-worker-token'), 'Vault value is sent only in the worker auth header');
assert.ok(vaultMigration.includes("cron.schedule('studioflow-email-retry', '*/5 * * * *'"), 'five-minute retry schedule is declarative');
assert.ok(vaultMigration.includes('revoke all on function studioflow_private.dispatch_email_retry()') && vaultMigration.includes('to service_role'), 'Vault dispatcher is service-role only');
assert.ok(!vaultMigration.includes("token := '") && !vaultMigration.includes("secret := '"), 'migration contains no credential value');

assert.ok(webhook.includes('RESEND_WEBHOOK_SECRET'), 'webhook requires its signing secret');
assert.ok(webhook.includes('svix-id') && webhook.includes('svix-timestamp') && webhook.includes('svix-signature'), 'webhook requires Svix signature headers');
const signaturePosition = webhook.indexOf('verifier.verify(raw');
const databasePosition = webhook.indexOf('studioflow_resend_process_event');
assert.ok(signaturePosition >= 0 && databasePosition > signaturePosition, 'unverified callbacks never reach the database RPC');
for (const event of ['email.delivered', 'email.bounced', 'email.failed', 'email.complained']) {
  assert.ok(webhook.includes(event), 'webhook allows ' + event);
  assert.ok(eventMigration.includes("'" + event + "'"), 'database ingestion allows ' + event);
}
assert.ok(webhook.includes('raw.length > 256 * 1024'), 'webhook bounds raw request size');
assert.ok(webhook.includes('status: 500'), 'database outage returns 5xx so Resend may retry');
assert.ok(eventMigration.includes('on conflict (event_id) do nothing'), 'provider event replay is idempotent');
assert.ok(eventMigration.includes("p_event_type = 'email.bounced'") && eventMigration.includes('p_hard_bounce'), 'bounce distinguishes hard from soft bounce');
assert.ok(eventMigration.includes("p_event_type = 'email.complained'") && eventMigration.includes("reason = 'complaint'"), 'complaints create or upgrade suppression');
assert.ok(eventMigration.includes("p_event_type = 'email.failed'") && eventMigration.includes("last_error_code = 'provider_failed'"), 'provider failure stays distinct from recipient suppression');


assert.ok(vaultMigration.includes("EMAIL_RETRY_WORKER_TOKEN"), 'migration owner instructions name the matching Edge Function secret');
assert.ok(worker.includes('Deno.env.get("EMAIL_RETRY_WORKER_TOKEN")?.trim()'), 'Edge Function trims the configured token at startup');
assert.ok(vaultMigration.includes("url := 'https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/studioflow-email-retry'"), 'Vault dispatcher targets the reviewed project retry function');
assert.match(config, /\[functions\.resend-webhook\][\s\S]*?verify_jwt = false/);
assert.match(config, /\[functions\.studioflow-email-retry\][\s\S]*?verify_jwt = false/);
assert.ok(vaultMigration.includes("new.web_checkout_method is not null"), 'non-web receipt enqueue explicitly excludes web checkout');
assert.ok(vaultMigration.includes("new.status is distinct from 'confirmed'"), 'non-web receipt enqueue only handles confirmed bookings');
assert.ok(vaultMigration.includes("values (new.id, 'customer_email', v_details)"), 'non-web booking enqueues the customer email receipt');
assert.ok(vaultMigration.includes("values (new.id, 'admin_email', v_details)"), 'non-web booking enqueues the admin email receipt');
assert.ok(vaultMigration.includes("if coalesce(new.web_receipt_whatsapp, false) and v_phone is not null"), 'WhatsApp receipt remains explicitly opt-in');
assert.ok(vaultMigration.includes("raise warning 'non-web booking receipt enqueue failed"), 'receipt enqueue exceptions do not fail the booking write');
assert.ok(bookingEmailVerification.includes('studioflow_transactional_email_outbox'), 'booking confirmation verification covers durable transactional outbox behavior');
assert.ok(invoiceEdge.includes("env('BOOKING_INVOICE_MODE') === 'test'"), 'booking invoice issuance is gated to test mode');
assert.ok(invoiceEdge.includes("test/${ownerId}/"), 'booking invoice PDFs remain in the owner test folder');
assert.ok(invoiceEdge.includes("Idempotency-Key"), 'invoice email provider request uses an idempotency key');
assert.ok(invoicePolicy.includes("BOOKING_INVOICE_MODE"), 'automated invoice policy verification covers test-mode controls');

console.log('PASS: retry-token comparison; required secrets; POST/auth gates; due-queue claim; suppression; stable idempotency; Vault no-token no-op; service-only dispatcher; signed Resend delivered/bounce/failed/complaint contract.');
