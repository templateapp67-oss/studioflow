import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import ts from 'typescript';

async function importTs(path) {
  const source = readFileSync(path, 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, strict: true },
    fileName: path,
  });
  return import('data:text/javascript;base64,' + Buffer.from(output.outputText).toString('base64'));
}

const path = 'supabase/functions/_shared/subscriptionWebhook.ts';
const webhook = await importTs(path);
const raw = new TextEncoder().encode('{"event":"payment.captured","label":"नमस्ते"}');
const secret = 'unit-test-webhook-secret-never-log';
const key = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
const signature = Buffer.from(await webcrypto.subtle.sign('HMAC', key, raw)).toString('hex');
const tests = [];
function pass(name) { tests.push(name); }
function inputError(fn, code, status = 400) {
  assert.throws(fn, error => error instanceof webhook.SubscriptionWebhookInputError && error.code === code && error.status === status);
}

// HMAC-SHA256: valid, malformed, missing, altered bytes, and crypto failures.
assert.equal(await webhook.verifyHmacSha256Hex(secret, raw, signature, webcrypto), true);
assert.equal(await webhook.verifyHmacSha256Hex(secret, raw, signature.toUpperCase(), webcrypto), true);
assert.equal(await webhook.verifyHmacSha256Hex(secret, raw, signature.slice(0, 62), webcrypto), false);
assert.equal(await webhook.verifyHmacSha256Hex(secret, raw, 'g'.repeat(64), webcrypto), false);
assert.equal(await webhook.verifyHmacSha256Hex(secret, raw, null, webcrypto), false);
assert.equal(await webhook.verifyHmacSha256Hex('', raw, signature, webcrypto), false);
assert.equal(await webhook.verifyHmacSha256Hex(secret, new Uint8Array([...raw, 0x20]), signature, webcrypto), false);
assert.equal(await webhook.verifyHmacSha256Hex(secret, raw, '0'.repeat(64), webcrypto), false, 'well-formed but incorrect signatures fail');
const cryptoThrows = { subtle: { importKey: async () => { throw new Error('internal crypto failure'); } } };
assert.equal(await webhook.verifyHmacSha256Hex(secret, raw, signature, cryptoThrows), false);
pass('HMAC accepts the correct raw-byte SHA-256 signature and rejects missing, malformed, changed-body and crypto-error cases');

// End-to-end signed ingress helper contract with deterministic durable-RPC doubles.
const ingressRaw = new TextEncoder().encode('{\n "id":"evt_ingress_fixture_01",\n "event":"payment.captured",\n "note":"Jaipur नमस्ते café",\n "payload":{"payment":{"entity":{"id":"pay_fixture123","order_id":"order_fixture123"}}}\n}');
const ingressSignature = Buffer.from(await webcrypto.subtle.sign('HMAC', key, ingressRaw)).toString('hex');
let enqueueCalls = 0;
let capturedArgs;
const persistedReceipt = { accepted: true, duplicate: false, status: 'received' };
const ingressStartedAt = performance.now();
const acceptedIngress = await webhook.acceptSubscriptionWebhookIngress({
  raw: ingressRaw,
  signature: ingressSignature,
  secret,
  headerEventId: 'evt_ingress_fixture_01',
  enqueue: async (args, signal) => {
    enqueueCalls++;
    capturedArgs = args;
    assert.equal(signal.aborted, false);
    return { data: persistedReceipt, error: null };
  },
});
const localMockAckMs = performance.now() - ingressStartedAt;
assert.deepEqual(acceptedIngress, {
  status: 200,
  body: { status: 'ok' },
  eventId: 'evt_ingress_fixture_01',
  eventType: 'payment.captured',
  duplicate: false,
});
assert.deepEqual(capturedArgs, {
  p_provider_event_id: 'evt_ingress_fixture_01',
  p_event_type: 'payment.captured',
  p_payload_sha256: Buffer.from(await webcrypto.subtle.digest('SHA-256', ingressRaw)).toString('hex'),
  p_raw_payload: new TextDecoder().decode(ingressRaw),
});
assert.ok(localMockAckMs < 200, `deterministic in-process receipt mock should ack promptly (${localMockAckMs.toFixed(1)}ms)`);
const beforeRejected = enqueueCalls;
const tamperedIngress = await webhook.acceptSubscriptionWebhookIngress({
  raw: new Uint8Array([...ingressRaw, 0x20]), signature: ingressSignature, secret,
  headerEventId: 'evt_ingress_fixture_01', enqueue: async () => { enqueueCalls++; return { data: persistedReceipt, error: null }; },
});
assert.deepEqual(tamperedIngress, { status: 401, body: { error: 'INVALID_WEBHOOK_SIGNATURE' } });
assert.equal(enqueueCalls, beforeRejected, 'signature failure must never reach persistence');
assert.deepEqual(await webhook.acceptSubscriptionWebhookIngress({ raw: ingressRaw, signature: null, secret, headerEventId: null, enqueue: async () => { throw new Error('must not execute'); } }), { status: 401, body: { error: 'MISSING_WEBHOOK_SIGNATURE' } });
assert.deepEqual(await webhook.acceptSubscriptionWebhookIngress({ raw: ingressRaw, signature: ingressSignature, secret: '', headerEventId: null, enqueue: async () => { throw new Error('must not execute'); } }), { status: 503, body: { error: 'WEBHOOK_NOT_CONFIGURED' } });
const duplicateIngress = await webhook.acceptSubscriptionWebhookIngress({
  raw: ingressRaw, signature: ingressSignature, secret, headerEventId: 'evt_ingress_fixture_01',
  enqueue: async () => ({ data: { accepted: true, duplicate: true, status: 'processing' }, error: null }),
});
assert.deepEqual(duplicateIngress, { status: 200, body: { status: 'ok' }, eventId: 'evt_ingress_fixture_01', eventType: 'payment.captured', duplicate: true });
const conflictIngress = await webhook.acceptSubscriptionWebhookIngress({
  raw: ingressRaw, signature: ingressSignature, secret, headerEventId: 'evt_ingress_fixture_01',
  enqueue: async () => ({ data: null, error: { message: 'WEBHOOK_EVENT_PAYLOAD_CONFLICT' } }),
});
assert.deepEqual(conflictIngress, { status: 409, body: { error: 'WEBHOOK_EVENT_CONFLICT' } });
const databaseFailureIngress = await webhook.acceptSubscriptionWebhookIngress({
  raw: ingressRaw, signature: ingressSignature, secret, headerEventId: 'evt_ingress_fixture_01',
  enqueue: async () => { throw new Error('private db diagnostic'); },
});
assert.deepEqual(databaseFailureIngress, { status: 503, body: { error: 'WEBHOOK_LEDGER_UNAVAILABLE' } });
const timeoutIngress = await webhook.acceptSubscriptionWebhookIngress({
  raw: ingressRaw, signature: ingressSignature, secret, headerEventId: 'evt_ingress_fixture_01', enqueueTimeoutMs: 5,
  enqueue: async (_args, signal) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))),
});
assert.deepEqual(timeoutIngress, { status: 503, body: { error: 'WEBHOOK_LEDGER_TIMEOUT' } });
pass(`signed ingress persists the exact UTF-8 bytes/hash before exact HTTP 200, acknowledges duplicates, rejects tampering/conflicts and maps DB failures/timeouts (local mocked ack ${localMockAckMs.toFixed(1)}ms)`);

// Durable enqueue response mapping: only confirmed receipts can become HTTP 200;
// conflicts are 409 and all returned/thrown database failures are retryable 503s.
assert.deepEqual(webhook.resolveSubscriptionWebhookReceipt({ accepted: true, duplicate: false, status: 'received' }, null), { accepted: true, duplicate: false });
assert.deepEqual(webhook.resolveSubscriptionWebhookReceipt({ accepted: true, duplicate: true, status: 'processed' }, null), { accepted: true, duplicate: true });
assert.deepEqual(webhook.resolveSubscriptionWebhookReceipt({ accepted: false }, { message: 'WEBHOOK_EVENT_PAYLOAD_CONFLICT' }), { accepted: false, status: 409, error: 'WEBHOOK_EVENT_CONFLICT' });
assert.deepEqual(webhook.resolveSubscriptionWebhookReceipt(null, { message: 'TEST_WEBHOOK_EVENT_PAYLOAD_CONFLICT' }), { accepted: false, status: 409, error: 'WEBHOOK_EVENT_CONFLICT' });
assert.deepEqual(webhook.resolveSubscriptionWebhookReceipt(null, { message: 'database unavailable with private detail' }), { accepted: false, status: 503, error: 'WEBHOOK_LEDGER_UNAVAILABLE' });
assert.deepEqual(webhook.resolveSubscriptionWebhookReceipt({ accepted: false }, null), { accepted: false, status: 503, error: 'WEBHOOK_LEDGER_UNAVAILABLE' });
assert.deepEqual(webhook.resolveSubscriptionWebhookReceipt({ accepted: 'true' }, null), { accepted: false, status: 503, error: 'WEBHOOK_LEDGER_UNAVAILABLE' });

assert.deepEqual(webhook.resolveSubscriptionWebhookReceipt({ accepted: true, duplicate: false, status: 'unknown' }, null), { accepted: false, status: 503, error: 'WEBHOOK_LEDGER_UNAVAILABLE' });
assert.deepEqual(webhook.resolveSubscriptionWebhookReceipt({ accepted: true, duplicate: false, status: 'received', detail: 'sensitive database diagnostic' }, { message: 'database error with sensitive details' }), { accepted: false, status: 503, error: 'WEBHOOK_LEDGER_UNAVAILABLE' });
pass('enqueue response mapping acknowledges only confirmed durable receipts and sanitizes conflict, malformed-result and database-error paths');

// Bounded stream reading: byte-for-byte, exact limit, overflow, bad length,
// and a stream that fails while being consumed.
const exact = await webhook.readBoundedRequestBody(new Request('https://example.test/hook', { method: 'POST', body: raw }));
assert.deepEqual(exact, raw);
const exactLimitBytes = new Uint8Array(64 * 1024).fill(0x61);
const atLimit = await webhook.readBoundedRequestBody(new Request('https://example.test/hook', { method: 'POST', body: exactLimitBytes }));
assert.equal(atLimit.byteLength, 64 * 1024);
const overLimitBytes = new Uint8Array(64 * 1024 + 1).fill(0x61);
await assert.rejects(() => webhook.readBoundedRequestBody(new Request('https://example.test/hook', { method: 'POST', body: overLimitBytes })), error => error.code === 'REQUEST_TOO_LARGE' && error.status === 413);
const malformedLengthRequest = { headers: new Headers({ 'content-length': '2x' }), body: null };
await assert.rejects(() => webhook.readBoundedRequestBody(malformedLengthRequest), error => error.code === 'INVALID_CONTENT_LENGTH' && error.status === 400);
const tooLargeDeclaredRequest = { headers: new Headers({ 'content-length': '65537' }), body: null };
await assert.rejects(() => webhook.readBoundedRequestBody(tooLargeDeclaredRequest), error => error.code === 'REQUEST_TOO_LARGE' && error.status === 413);
const hugeDeclaredRequest = { headers: new Headers({ 'content-length': '999999999999999999999999' }), body: null };
await assert.rejects(() => webhook.readBoundedRequestBody(hugeDeclaredRequest), error => error.code === 'REQUEST_TOO_LARGE' && error.status === 413);
const failedStreamRequest = {
  headers: new Headers(),
  body: new ReadableStream({ start(controller) { controller.error(new Error('private stream detail')); } }),
};
await assert.rejects(() => webhook.readBoundedRequestBody(failedStreamRequest), error => error.code === 'REQUEST_BODY_READ_FAILED' && error.status === 400 && !error.message.includes('private'));
pass('bounded request reader preserves original bytes, enforces 64 KiB, and sanitizes malformed-length/stream errors');

// Strict decode and JSON object parsing.
assert.equal(webhook.parseJsonObject(raw).label, 'नमस्ते');
inputError(() => webhook.parseJsonObject(new Uint8Array()), 'EMPTY_REQUEST_BODY');
inputError(() => webhook.parseJsonObject(new Uint8Array([0xc3, 0x28])), 'INVALID_UTF8');
inputError(() => webhook.parseJsonObject(new TextEncoder().encode('{broken')), 'INVALID_JSON');
inputError(() => webhook.parseJsonObject(new TextEncoder().encode('[]')), 'INVALID_JSON_OBJECT');
inputError(() => webhook.parseJsonObject(new TextEncoder().encode('null')), 'INVALID_JSON_OBJECT');
pass('empty, malformed UTF-8, malformed JSON, arrays and non-object JSON are rejected safely');

// Hash and metadata are derived from the exact bytes (not JSON serialization).
const body = {
  id: 'evt_fixture_012345',
  event: 'payment.captured',
  payload: { payment: { entity: { id: 'pay_fixture123', order_id: 'order_fixture123' } } },
};
const signedText = JSON.stringify({ ...body, note: 'café  नमस्ते' });
const signedBytes = new TextEncoder().encode(signedText);
const parsed = webhook.parseJsonObject(signedBytes);
const meta = await webhook.validateRazorpayWebhookMetadata(parsed, null, signedBytes);
const expectedHash = Buffer.from(await webcrypto.subtle.digest('SHA-256', signedBytes)).toString('hex');
assert.equal(meta.payloadSha256, expectedHash);
assert.equal(meta.eventId, body.id);
assert.equal(meta.eventType, body.event);
assert.equal((await webhook.validateRazorpayWebhookMetadata(parsed, null, signedBytes)).eventId, meta.eventId);
const headerWins = await webhook.validateRazorpayWebhookMetadata(parsed, body.id, signedBytes);
assert.equal(headerWins.eventId, body.id);
const noId = { event: 'payment.captured', payload: body.payload };
const fallbackOne = await webhook.validateRazorpayWebhookMetadata(noId, null, signedBytes);
const fallbackTwo = await webhook.validateRazorpayWebhookMetadata(noId, null, signedBytes);
assert.equal(fallbackOne.eventId, `body-${expectedHash}`);
assert.equal(fallbackOne.eventId, fallbackTwo.eventId);
await assert.rejects(() => webhook.validateRazorpayWebhookMetadata({ ...parsed, id: 'bad id' }, null, signedBytes), error => error.code === 'INVALID_WEBHOOK_EVENT_ID');
await assert.rejects(() => webhook.validateRazorpayWebhookMetadata(parsed, 'bad/id', signedBytes), error => error.code === 'INVALID_WEBHOOK_EVENT_ID');
await assert.rejects(() => webhook.validateRazorpayWebhookMetadata(parsed, 'evt_conflict_0123', signedBytes), error => error.code === 'WEBHOOK_EVENT_ID_MISMATCH');
await assert.rejects(() => webhook.validateRazorpayWebhookMetadata({ ...parsed, event: 'Payment Captured' }, null, signedBytes), error => error.code === 'INVALID_WEBHOOK_EVENT_TYPE');
await assert.rejects(() => webhook.validateRazorpayWebhookMetadata({ event: 'payment.captured' }, null, signedBytes), error => error.code === 'INVALID_WEBHOOK_EVENT_PAYLOAD');
await assert.rejects(() => webhook.validateRazorpayWebhookMetadata({ event: 'refund.processed', payload: { refund: { entity: { id: 'not-refund' } } } }, null, signedBytes), error => error.code === 'INVALID_WEBHOOK_EVENT_PAYLOAD');
await assert.rejects(() => webhook.validateRazorpayWebhookMetadata({ event: 'refund.unexpected', payload: { refund: { entity: { id: 'rfnd_fixture123' } } } }, null, signedBytes), error => error.code === 'INVALID_WEBHOOK_EVENT_TYPE');
const refund = await webhook.validateRazorpayWebhookMetadata({ event: 'refund.processed', payload: { refund: { entity: { id: 'rfnd_fixture123' } } } }, null, signedBytes);
assert.equal(refund.eventType, 'refund.processed');
assert.equal(webhook.SUPPORTED_RAZORPAY_WEBHOOK_EVENTS.length, 17);
pass('provider/header IDs, deterministic body-hash fallback, supported event metadata, Unicode hash and payload validation work');

// Verify the handler wires verification before parsing, persists the raw
// receipt before returning, and isolates financial processing behind a tokenized worker.
const edge = readFileSync('supabase/functions/studioflow-subscriptions/index.ts', 'utf8');
const ingressHelperSource = readFileSync('supabase/functions/_shared/subscriptionWebhook.ts', 'utf8');
const parseIndex = ingressHelperSource.indexOf('body = parseJsonObject(input.raw)');
assert.ok(parseIndex >= 0);
assert.match(
  ingressHelperSource.slice(0, parseIndex),
  /if \(\s*!await verifyHmacSha256Hex\(input\.secret, input\.raw, input\.signature\) &&\s*\(!input\.previousSecret \|\| !await verifyHmacSha256Hex\(input\.previousSecret, input\.raw, input\.signature\)\)\s*\) \{\s*return \{ status: 401/,
  'both key checks must authenticate the original bytes before parsing, with a 401 when neither matches',
);
assert.ok(edge.includes('acceptSubscriptionWebhookIngress({'), 'the actual request handler uses the tested ingress orchestration');
assert.ok(edge.includes('enqueueTimeoutMs: 1600'), 'the durable RPC wait has a bounded timeout');
assert.match(edge, /Access-Control-Allow-Headers[\s\S]*x-razorpay-signature[\s\S]*x-razorpay-event-id[\s\S]*x-subscription-webhook-worker-token[\s\S]*x-email-worker-token/);
assert.match(edge, /request\.headers\.has\(\s*"x-email-worker-token"\s*,?\s*\)/, 'existing email retry worker path remains available');
assert.match(edge, /request\.headers\.has\(\s*"x-subscription-webhook-worker-token"\s*,?\s*\)/, 'webhook worker uses a distinct token header');
assert.ok(edge.includes('enqueue_subscription_test_webhook') && edge.includes('enqueue_subscription_webhook'), 'Test and Live ingress use separate durable receipt RPCs');
assert.ok(ingressHelperSource.includes('p_raw_payload: rawPayload'), 'the authenticated raw payload is included in the durable receipt');
assert.match(ingressHelperSource, /resolveSubscriptionWebhookReceipt\(\s*response\?\.data,\s*response\?\.error,\s*\)/, 'only explicit durable enqueue success maps to HTTP 200');
assert.ok(ingressHelperSource.includes('controller.signal.aborted') && ingressHelperSource.includes('"WEBHOOK_LEDGER_TIMEOUT"') && ingressHelperSource.includes('"WEBHOOK_LEDGER_UNAVAILABLE"'), 'database timeout and unavailable paths both fail closed with 503');
assert.ok(edge.includes('process_subscription_webhook_events'), 'worker action is present');
assert.match(edge, /const privilegedWebhookAdminAction = \[[\s\S]*?"requeue_subscription_webhook"[\s\S]*?user\.factors\?\.some\(\(factor\) => factor\.status === "verified"\)/, 'manual webhook retry is included in the MFA-gated privileged admin actions');
assert.match(edge, /if \(privilegedWebhookAdminAction\)[\s\S]*?\.from\("app_admins"\)[\s\S]*?if \(!adminRecord\)/, 'privileged webhook actions require an authenticated app-admin record');
const requeueStart = edge.indexOf('if (body.action === "requeue_subscription_webhook")');
const requeueEnd = edge.indexOf("\n    // Owner authorization", requeueStart);
assert.ok(requeueStart >= 0 && requeueEnd > requeueStart, 'manual webhook retry action exists');
const requeueBlock = edge.slice(requeueStart, requeueEnd);
assert.match(requeueBlock, /p_actor: user\.id[\s\S]*?p_reason_code: reasonCode/, 'manual webhook retry records the authenticated actor and reason audit code');
assert.ok(edge.includes('body.mode !== mode') && edge.includes('p_mode: mode'), 'manual requeue is confined to the currently configured Live/Test ledger');
assert.match(edge, /WEBHOOK_REQUEUE_UNAVAILABLE"\s*\},\s*503/, 'manual requeue RPC failures and timeouts fail closed with HTTP 503');
assert.ok(edge.includes('SUBSCRIPTION_WEBHOOK_WORKER_TOKEN'), 'worker requires an independent secret');
assert.match(edge, /body\.action === "verify_subscription_webhook_worker_token"[\s\S]*?secretMatches\(expectedToken, suppliedToken\)[\s\S]*?return respond\(\{ authorized: true \}\)/, 'no-side-effect probe proves Vault/Edge token parity without exposing either value');
assert.ok(edge.includes('awaitSubscriptionWebhookRpc') && edge.includes('}),\n          10_000,'), 'worker claim/finalize/manual-requeue RPC waits are explicitly abort-bounded');
assert.match(readFileSync('supabase/functions/_shared/subscriptionWebhookRpc.mjs', 'utf8'), /AbortSignal\.timeout\(timeoutMs\)/, 'RPC timeout helper rejects rather than reporting a false success');
assert.ok(edge.includes('claim_subscription_webhook_dispatch') && edge.includes('p_mode: mode'), 'worker claims through one mode-isolated tokenized dispatcher');
assert.ok(edge.includes('queued.dispatch_token') && edge.includes('p_dispatch_token: dispatchToken'), 'worker validates and returns the database claim token during finalization');
assert.ok(edge.includes('finish_subscription_webhook_dispatch') && edge.includes('p_processing_result: processingResult'), 'worker records a summarized result and finalizes only under the exact claim token');
assert.ok(edge.includes('dispatchResult = requiresReview.has(dispatchError) ? "review" : "retry"'), 'integrity and missing mapping failures enter review while transient provider and mapping lookup failures receive scheduled retry');
assert.ok(edge.includes('await processRazorpaySubscriptionEvent(storedBody)'), 'all financial event handling is centralized in the one processor');
assert.ok(edge.includes('storedHash !== queued.payload_sha256'), 'worker re-hashes payload before processing');
assert.match(edge, /eventType === "order\.paid"[\s\S]*?PAID_ORDER_CAPTURE_NOT_UNIQUE/);
assert.match(edge, /payments\/\$\{encodeURIComponent\(paymentPayload\.id\)\}[\s\S]*?SUBSCRIPTION_ORDER_OWNERSHIP_OR_AMOUNT_MISMATCH/);
const lifecycleSource = readFileSync('supabase/functions/_shared/subscriptionLifecycleWebhook.mjs', 'utf8');
assert.ok(lifecycleSource.includes('get_razorpay_subscription_mapping') && lifecycleSource.includes('sync_razorpay_subscription_mapping'), 'lifecycle worker verifies the registered mapping and syncs only provider-canonical subscription state');
assert.ok(edge.includes('processVerifiedRecurringCharge') && edge.includes('activate_razorpay_subscription_charge'), 'subscription.charged and payment.captured renewals share the idempotent verified charge path');
assert.ok(edge.includes('record_test_razorpay_subscription_charge') && edge.includes('record_razorpay_subscription_attempt'), 'Test Mode and payment attempts use separate mapped ledgers');
assert.ok(edge.includes('record_razorpay_subscription_refund'), 'recurring refund events require verified subscription mapping and use a refund ledger');
assert.ok(edge.includes('SUBSCRIPTION_MAPPING_NOT_FOUND_OR_MISMATCHED'), 'missing mappings fail recoverably without inferring workspace ownership');
assert.ok(edge.includes('get_subscription_credit_note_for_refund'), 'refund replays look up an existing credit note before reserving a new number');
assert.ok(edge.includes('Authorization'), 'existing owner JWT path remains present');
const rawReadIndex = edge.indexOf('raw = await readBoundedRequestBody(request)');
const ingressStart = edge.indexOf('if (webhookSignature !== null) {', rawReadIndex);
const ingressEnd = edge.indexOf('\n    let body;', ingressStart);
const workerStart = edge.indexOf('if (body.action === "process_subscription_webhook_events")', ingressEnd);
assert.ok(rawReadIndex >= 0 && ingressStart > rawReadIndex && ingressEnd > ingressStart && workerStart > ingressEnd, 'raw-byte ingress, ordinary action parsing, and processing worker remain distinct operations');
assert.doesNotMatch(edge.slice(ingressStart, ingressEnd), /processRazorpaySubscriptionEvent\(|\bprovider\(/, 'ingress must only enqueue and acknowledge, never call provider APIs or financial processing inline');
assert.match(edge.slice(ingressStart, ingressEnd), /return respond\(ingress\.body, ingress\.status\)/);
assert.match(ingressHelperSource, /body: \{ status: "ok" \}/);
assert.ok(edge.includes('await processRazorpaySubscriptionEvent(storedBody)'), 'financial processing runs in the separate worker path');
assert.ok(edge.includes('studioflow_is_salon_owner'), 'existing owner authorization remains present');
assert.ok(edge.includes('user.factors?.some'), 'existing MFA enforcement remains present');
assert.match(edge, /if \(request\.method === "OPTIONS"\)[\s\S]*?status: 204/);
assert.match(edge, /if \(request\.method !== "POST"\)[\s\S]*?\}, 405\)/);
assert.match(edge, /origin && isAllowedSubscriptionOrigin\(origin\)[\s\S]*?cors\["Access-Control-Allow-Origin"\] = origin/);
assert.match(edge, /origin && !isAllowedSubscriptionOrigin\(origin\)[\s\S]*?respond\(\{ error: "ORIGIN_NOT_ALLOWED" \}, 403\)/);
assert.match(edge, /"Vary": "Origin"/);
assert.match(edge, /"Access-Control-Allow-Methods"[\s\S]*?"POST, OPTIONS"/);
assert.doesNotMatch(edge, /Access-Control-Allow-Origin"\s*:\s*"\*"/);
pass('Edge handler verifies original bytes before parsing, retains owner/MFA/email-worker paths, and preserves restricted CORS/method handling');

console.log(`PASS: ${tests.length} subscription webhook ingress verification groups; ${tests.length} executed successfully.`);
