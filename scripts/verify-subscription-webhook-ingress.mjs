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
await assert.rejects(() => webhook.validateRazorpayWebhookMetadata({ event: 'refund.unexpected', payload: { refund: { entity: { id: 'rfnd_fixture123' } } } }, null, signedBytes), error => error.code === 'UNSUPPORTED_WEBHOOK_EVENT_TYPE');
const refund = await webhook.validateRazorpayWebhookMetadata({ event: 'refund.processed', payload: { refund: { entity: { id: 'rfnd_fixture123' } } } }, null, signedBytes);
assert.equal(refund.eventType, 'refund.processed');
pass('provider/header IDs, deterministic body-hash fallback, supported event metadata, Unicode hash and payload validation work');

// Verify the handler wires verification before parsing, persists the raw
// receipt before returning, and isolates financial processing behind a tokenized worker.
const edge = readFileSync('supabase/functions/studioflow-subscriptions/index.ts', 'utf8');
const verifyIndex = edge.indexOf('if (webhookSignature !== null && !await signatureMatches');
const parseIndex = edge.indexOf('body = parseJsonObject(raw)');
assert.ok(verifyIndex >= 0 && parseIndex > verifyIndex, 'raw-body signature check must precede JSON parsing');
assert.ok(edge.includes('request.headers.has("x-email-worker-token")'), 'existing email retry worker path remains available');
assert.ok(edge.includes('request.headers.has("x-subscription-webhook-worker-token")'), 'webhook worker uses a distinct token header');
assert.ok(edge.includes('enqueue_subscription_test_webhook') && edge.includes('enqueue_subscription_webhook'), 'Test and Live ingress use separate durable receipt RPCs');
assert.ok(edge.includes('p_raw_payload: rawPayload'), 'the authenticated raw payload is included in the durable receipt');
assert.ok(edge.includes('resolveSubscriptionWebhookReceipt(enqueueResponse.data, enqueueResponse.error)'), 'only explicit durable enqueue success maps to HTTP 200');
assert.match(edge, /catch\s*\{\s*return respond\(\{ error: "WEBHOOK_LEDGER_UNAVAILABLE" \}, 503\);\s*\}/);
assert.ok(edge.includes('process_subscription_webhook_events'), 'worker action is present');
assert.ok(edge.includes('SUBSCRIPTION_WEBHOOK_WORKER_TOKEN'), 'worker requires an independent secret');
assert.ok(edge.includes('claim_subscription_test_webhook_events') && edge.includes('claim_subscription_webhook_events'), 'worker claims from mode-isolated ledgers');
assert.ok(edge.includes('storedHash !== queued.payload_sha256'), 'worker re-hashes payload before processing');
assert.ok(edge.includes('Authorization'), 'existing owner JWT path remains present');
const ingressStart = edge.indexOf('if (webhookSignature !== null) {', parseIndex);
const workerStart = edge.indexOf('if (body.action === "process_subscription_webhook_events")', ingressStart);
assert.ok(ingressStart >= 0 && workerStart > ingressStart, 'ingress and processing worker remain distinct operations');
assert.doesNotMatch(edge.slice(ingressStart, workerStart), /processRazorpaySubscriptionEvent\(body\)/, 'ingress must only enqueue and acknowledge, never run financial processing inline');
assert.ok(edge.includes('await processRazorpaySubscriptionEvent(storedBody)'), 'financial processing runs in the separate worker path');
assert.ok(edge.includes('studioflow_is_salon_owner'), 'existing owner authorization remains present');
assert.ok(edge.includes('user.factors?.some'), 'existing MFA enforcement remains present');
assert.match(edge, /if \(request\.method === "OPTIONS"\)[\s\S]*?status: 204/);
assert.match(edge, /if \(request\.method !== "POST"\)[\s\S]*?\}, 405\)/);
assert.match(edge, /!isAllowedSubscriptionOrigin\(origin\)[\s\S]*?status: 403/);
assert.match(edge, /"Vary": "Origin"/);
assert.match(edge, /"Access-Control-Allow-Methods"[\s\S]*?"POST, OPTIONS"/);
assert.doesNotMatch(edge, /Access-Control-Allow-Origin"\s*:\s*"\*"/);
pass('Edge handler verifies original bytes before parsing, retains owner/MFA/email-worker paths, and preserves restricted CORS/method handling');

console.log(`PASS: ${tests.length} subscription webhook ingress verification groups; ${tests.length} executed successfully.`);
