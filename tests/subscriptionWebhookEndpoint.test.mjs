import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { build } from 'esbuild';

const ownerId = '407225d2-7ef1-43b4-b243-4f375f5ed651';
const localOrderId = '8ea72405-aa68-4a99-8d08-1dafa122527c';
const origin = 'https://nexorasalon.online';
const endpoint = 'https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/studioflow-subscriptions';
const webhookSecret = 'fixture-webhook-secret';
const workerToken = 'fixture-worker-secret';
const orderId = 'order_fixture';
const paymentId = 'pay_fixture';
const captured = { id: paymentId, order_id: orderId, status: 'captured', captured: true, amount: 99900, amount_refunded: 0, currency: 'INR' };
const providerOrder = () => ({
  id: orderId, amount: 99900, currency: 'INR', amount_paid: 99900, status: 'paid', receipt: localOrderId,
  notes: {
    purpose: env.SUBSCRIPTION_RAZORPAY_MODE === 'test' ? 'nexora_subscription_test' : 'nexora_subscription',
    workspace_owner: ownerId,
    subscription_order: localOrderId,
  },
});
let handler;
let env;
let rpcCalls;
let routes;
let providerCalls;
let authCalls;
let claims;
let providerStatus;
let providerError;
let amountRefunded;
const originalFetch = globalThis.fetch;
const originalDeno = globalThis.Deno;

before(async () => {
  globalThis.Deno = {
    env: { get: (name) => env?.[name] },
    serve: (callback) => { handler = callback; },
  };
  globalThis.subscriptionWebhookTestClient = () => ({
    auth: {
      getUser: async () => {
        authCalls++;
        return { data: { user: null }, error: { code: 'fixture_invalid_user' } };
      },
    },
    rpc(name, params) {
      rpcCalls.push({ name, params });
      assert.ok(routes[name], `Unexpected RPC: ${name}`);
      const pending = Promise.resolve().then(() => routes[name](params));
      pending.abortSignal = (signal) => {
        assert.ok(signal instanceof AbortSignal);
        return pending;
      };
      return pending;
    },
  });
  globalThis.fetch = async (url) => {
    const path = String(url).replace('https://api.razorpay.com/v1/', '');
    providerCalls.push(path);
    if (providerError) throw providerError;
    if (providerStatus) return Response.json({ error: { code: 'BAD_REQUEST_ERROR' } }, { status: providerStatus });
    if (path === `orders/${orderId}`) return Response.json(providerOrder());
    if (path === `orders/${orderId}/payments`) return Response.json({ items: [captured] });
    if (path === `payments/${paymentId}`) return Response.json({ ...captured, amount_refunded: amountRefunded });
    if (path === 'refunds/rfnd_fixture') {
      return Response.json({ id: 'rfnd_fixture', payment_id: paymentId, amount: 25000, currency: 'INR', status: 'processed' });
    }
    if (path === 'subscriptions/sub_fixture') {
      return Response.json({ id: 'sub_fixture', plan_id: 'plan_fixture', status: 'halted' });
    }
    throw new Error('Unexpected provider call');
  };
  const bundle = await build({
    entryPoints: ['supabase/functions/studioflow-subscriptions/index.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
    plugins: [{
      name: 'subscription-webhook-supabase-test-double',
      setup(plugin) {
        plugin.onResolve({ filter: /^npm:@supabase\/supabase-js@/ }, () => ({
          namespace: 'test-double', path: 'supabase',
        }));
        plugin.onLoad({ filter: /.*/, namespace: 'test-double' }, () => ({
          contents: 'export const createClient = (...args) => globalThis.subscriptionWebhookTestClient(...args);',
        }));
      },
    }],
  });
  await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
  assert.equal(typeof handler, 'function');
});

after(() => {
  globalThis.fetch = originalFetch;
  if (originalDeno) globalThis.Deno = originalDeno;
  else delete globalThis.Deno;
  delete globalThis.subscriptionWebhookTestClient;
});

beforeEach(() => {
  env = {
    SUPABASE_URL: new URL(endpoint).origin,
    SUPABASE_SERVICE_ROLE_KEY: 'fixture-role',
    SUPABASE_ANON_KEY: 'fixture-anon',
    SUBSCRIPTION_RAZORPAY_MODE: 'live',
    SUBSCRIPTION_RAZORPAY_KEY_ID: 'rzp_live_fixture',
    SUBSCRIPTION_RAZORPAY_KEY_SECRET: 'fixture-api-key',
    SUBSCRIPTION_RAZORPAY_WEBHOOK_SECRET: webhookSecret,
    SUBSCRIPTION_WEBHOOK_WORKER_TOKEN: workerToken,
  };
  rpcCalls = [];
  providerCalls = [];
  claims = [];
  authCalls = 0;
  providerStatus = 0;
  providerError = null;
  amountRefunded = 0;
  routes = {
    enqueue_subscription_webhook: () => accepted(),
    enqueue_subscription_test_webhook: () => accepted(),
    claim_subscription_webhook_dispatch: () => ({ data: claims.shift() || null }),
    finish_subscription_webhook_dispatch: () => ({ data: true }),
    get_razorpay_subscription_mapping: () => ({ data: null }),
    get_subscription_payment_success_email_context: () => ({ data: null }),
  };
});

function accepted(duplicate = false) {
  return { data: { accepted: true, duplicate, status: 'received' } };
}

function event(eventType, payload) {
  return JSON.stringify({ event: eventType, payload });
}
const paymentEntity = { payment: { entity: { id: paymentId, order_id: orderId } } };
const captureEvent = event('payment.captured', paymentEntity);
function deliver(raw = captureEvent, signingKey = webhookSecret) {
  return handler(new Request(endpoint, {
    method: 'POST', body: raw,
    headers: {
      'x-razorpay-signature': createHmac('sha256', signingKey).update(raw).digest('hex'),
      'x-razorpay-event-id': 'evt_fixture',
    },
  }));
}
function worker(token = workerToken) {
  return handler(new Request(endpoint, {
    method: 'POST',
    body: JSON.stringify({ action: 'process_subscription_webhook_events' }),
    headers: { 'x-subscription-webhook-worker-token': token },
  }));
}
function job(raw = captureEvent) {
  return {
    id: ownerId, dispatch_token: localOrderId, raw_payload: raw,
    provider_event_id: 'evt_fixture', event_type: JSON.parse(raw).event,
    payload_sha256: createHash('sha256').update(raw).digest('hex'),
  };
}
function liveActivationFixtures() {
  routes.studioflow_activate_paid_subscription = () => ({ data: { success: true } });
  routes.record_subscription_payment_attempt = () => ({ data: { id: ownerId } });
  routes.get_subscription_invoice_email_document = () => ({ data: { id: ownerId, pdf_storage_path: "fixture.pdf" } });
  routes.claim_subscription_payment_success_email_job = () => ({ data: { claimed: false, status: 'sent' } });
}

test('webhook acknowledges only after the durable write and never calls the provider inline', async () => {
  let release;
  const written = new Promise((resolve) => { release = resolve; });
  let entered;
  const enteredEnqueue = new Promise((resolve) => { entered = resolve; });
  routes.enqueue_subscription_webhook = ({ p_raw_payload }) => {
    assert.equal(p_raw_payload, captureEvent);
    entered();
    return written;
  };
  let acknowledged = false;
  const start = performance.now();
  const response = deliver().then((value) => {
    acknowledged = true;
    return value;
  });
  await Promise.race([enteredEnqueue, response.then(value => assert.fail(`Responded before enqueue: ${value.status}`))]);
  assert.equal(acknowledged, false);
  release(accepted());
  const ack = await response;
  assert.equal(ack.status, 200);
  assert.deepEqual(await ack.json(), { status: 'ok' });
  assert.ok(performance.now() - start < 2000);
  assert.deepEqual(providerCalls, []);
});

test('concurrent fixture acknowledgements return 200 for the accepted event and duplicate', async () => {
  const ids = new Set();
  routes.enqueue_subscription_webhook = ({ p_provider_event_id }) => {
    const duplicate = ids.has(p_provider_event_id);
    ids.add(p_provider_event_id);
    return accepted(duplicate);
  };
  const responses = await Promise.all([deliver(), deliver()]);
  assert.deepEqual(responses.map((response) => response.status), [200, 200]);
  assert.equal(ids.size, 1);
});

test('database outage or unsigned delivery cannot return 200', async () => {
  routes.enqueue_subscription_webhook = () => ({ error: { code: 'fixture_unavailable' } });
  assert.equal((await deliver()).status, 503);
  const unsigned = await handler(new Request(endpoint, { method: 'POST', body: captureEvent }));
  assert.equal(unsigned.status, 401);
  assert.equal(rpcCalls.length, 1);
});

test('payload conflict returns 409', async () => {
  routes.enqueue_subscription_webhook = () => ({ error: { message: 'WEBHOOK_EVENT_PAYLOAD_CONFLICT' } });
  assert.equal((await deliver()).status, 409);
});

test('CORS preflight, methods and unauthenticated owner requests retain their guards', async () => {
  const allowed = await handler(new Request(endpoint, { method: 'OPTIONS', headers: { origin } }));
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('access-control-allow-origin'), origin);
  const denied = await handler(new Request(endpoint, { method: 'OPTIONS', headers: { origin: 'https://example.test' } }));
  assert.equal(denied.status, 403);
  assert.equal((await handler(new Request(endpoint))).status, 405);
  const owner = await handler(new Request(endpoint, {
    method: 'POST', body: '{"action":"create_order"}', headers: { origin, authorization: 'Bearer fixture-invalid' },
  }));
  assert.equal(owner.status, 401);
  assert.equal(authCalls, 1);
  assert.deepEqual(providerCalls, []);
});

test('worker authentication is required before any queue work', async () => {
  assert.equal((await worker('incorrect')).status, 401);
  assert.deepEqual(rpcCalls, []);
  assert.equal((await worker('')).status, 401);
  env.SUBSCRIPTION_WEBHOOK_WORKER_TOKEN = '';
  assert.equal((await worker('')).status, 503);
  assert.deepEqual(rpcCalls, []);
});

test('worker records retryable Razorpay timeouts and backs off after a 429', async () => {
  claims.push(job());
  providerError = new DOMException('fixture timeout', 'TimeoutError');
  assert.equal((await worker()).status, 200);
  assert.equal(rpcCalls.find(({ name }) => name === 'finish_subscription_webhook_dispatch').params.p_error, 'RAZORPAY_TIMEOUT');

  rpcCalls = [];
  providerError = null;
  providerStatus = 429;
  claims.push(job(), job());
  assert.equal((await worker()).status, 200);
  const result = rpcCalls.find(({ name }) => name === 'finish_subscription_webhook_dispatch').params;
  assert.equal(result.p_result, 'retry');
  assert.equal(result.p_error, 'RAZORPAY_RATE_LIMIT');
  assert.equal(claims.length, 1);
});

test('capture and order.paid use the same verified payment and activation RPC', async () => {
  liveActivationFixtures();
  claims.push(job(), job(event('order.paid', { order: { entity: { id: orderId } } })));
  assert.equal((await (await worker()).json()).processed, 1);
  assert.equal((await (await worker()).json()).processed, 1);
  const effects = rpcCalls.filter(({ name }) => name === 'studioflow_activate_paid_subscription');
  assert.equal(effects.length, 2);
  assert.deepEqual(effects[0].params, effects[1].params);
  assert.equal(effects[0].params.p_provider_payment, paymentId);
  assert.ok(providerCalls.includes(`orders/${orderId}/payments`));
});

test('out-of-order authorization checks the provider state and processes an already captured payment', async () => {
  liveActivationFixtures();
  claims.push(job(event('payment.authorized', paymentEntity)));
  const response = await worker();
  assert.equal((await response.json()).processed, 1);
  assert.equal(rpcCalls.find(({ name }) => name === 'record_subscription_payment_attempt').params.p_status, 'captured');
});

test('Test Mode verifies capture only against the test ledger', async () => {
  env.SUBSCRIPTION_RAZORPAY_MODE = 'test';
  env.SUBSCRIPTION_RAZORPAY_KEY_ID = 'rzp_test_fixture';
  routes.record_subscription_test_payment_attempt = () => ({ data: { test_payment_recorded: true } });
  assert.equal((await deliver()).status, 200);
  claims.push(job());
  assert.equal((await (await worker()).json()).processed, 1);
  assert.ok(rpcCalls.find(({ name }) => name === 'record_subscription_test_payment_attempt'));
  assert.ok(rpcCalls.some(({ name }) => name === 'enqueue_subscription_test_webhook'));
  assert.ok(!rpcCalls.some(({ name }) => name === 'enqueue_subscription_webhook'));
  for (const entry of rpcCalls.filter(({ name }) => /_(claim|finish)_/.test(name) || name.includes('_dispatch'))) {
    assert.equal(entry.params.p_mode, 'test');
  }
  assert.ok(!rpcCalls.some(({ name }) => name === 'studioflow_activate_paid_subscription'));
});

test('processing database failures are recorded for retry after acknowledgement', async () => {
  liveActivationFixtures();
  routes.studioflow_activate_paid_subscription = () => ({ error: { code: 'fixture_unavailable' } });
  assert.equal((await deliver()).status, 200);
  claims.push(job());
  const response = await worker();
  assert.equal((await response.json()).dispatch_status, 'retry');
  assert.equal(rpcCalls.find(({ name }) => name === 'finish_subscription_webhook_dispatch').params.p_error, 'SUBSCRIPTION_ACTIVATION_FAILED');
});

test('unmapped recurring events are held for review without changing entitlement', async () => {
  claims.push(job(event('subscription.halted', { subscription: { entity: { id: 'sub_fixture' } } })));
  assert.equal((await (await worker()).json()).dispatch_status, 'review');
  assert.deepEqual(providerCalls, ['subscriptions/sub_fixture']);
  assert.equal(rpcCalls.find(({ name }) => name === 'finish_subscription_webhook_dispatch').params.p_error,
    'SUBSCRIPTION_MAPPING_NOT_FOUND_OR_MISMATCHED');
  assert.ok(!rpcCalls.some(({ name }) => name === 'studioflow_activate_paid_subscription'));
});

test('late refund.created reconciles the provider’s processed refund without issuing a second credit note', async () => {
  routes.record_subscription_refund = () => ({ data: { id: ownerId, status: 'processed' } });
  amountRefunded = 25000;
  routes.get_subscription_credit_note_for_refund = () => ({ data: { id: ownerId, credit_note_number: 'fixture-credit-note' } });
  claims.push(job(event('refund.created', { refund: { entity: { id: 'rfnd_fixture' } } })));
  assert.equal((await (await worker()).json()).processed, 1);
  assert.equal(rpcCalls.find(({ name }) => name === 'record_subscription_refund').params.p_status, 'processed');
  assert.ok(rpcCalls.some(({ name }) => name === 'get_subscription_credit_note_for_refund'));
  assert.ok(!rpcCalls.some(({ name }) => name === 'reserve_subscription_invoice_number'));
});

test('Test Mode verifies refunds without writing to the live financial ledger', async () => {
  env.SUBSCRIPTION_RAZORPAY_MODE = 'test';
  env.SUBSCRIPTION_RAZORPAY_KEY_ID = 'rzp_test_fixture';
  routes.has_subscription_test_refund_capture = ({ p_provider_payment_id, p_owner_id }) => ({
    data: p_provider_payment_id === paymentId && p_owner_id === ownerId,
  });
  amountRefunded = 25000;
  const raw = event('refund.processed', { refund: { entity: { id: 'rfnd_fixture' } } });
  assert.equal((await deliver(raw)).status, 200);
  claims.push(job(raw));
  assert.equal((await (await worker()).json()).processed, 1);
  assert.ok(rpcCalls.find(({ name }) => name === 'has_subscription_test_refund_capture'));
  assert.ok(!rpcCalls.some(({ name }) => name === 'record_subscription_refund'));
});

test('the previous signing key only works when both the active key and rotation key are configured', async () => {
  assert.equal((await deliver(captureEvent, 'previous-fixture')).status, 401);
  assert.equal(rpcCalls.length, 0);
  env.SUBSCRIPTION_RAZORPAY_WEBHOOK_PREVIOUS_SECRET = 'previous-fixture';
  assert.equal((await deliver(captureEvent, 'previous-fixture')).status, 200);
  assert.equal(rpcCalls.length, 1);
  env.SUBSCRIPTION_RAZORPAY_WEBHOOK_SECRET = '';
  assert.equal((await deliver(captureEvent, 'previous-fixture')).status, 503);
  assert.equal(rpcCalls.length, 1);
});

test('alert failure cannot replace a completed queue-drain response', async () => {
  env.SUBSCRIPTION_WEBHOOK_ALERT_EMAIL = 'ops@example.test';
  routes.queue_subscription_webhook_alert = () => ({ error: { message: 'fixture unavailable' } });
  const response = await worker();
  assert.deepEqual(await response.json(), { processed: 0, failed: 0 });
  assert.equal(response.status, 200);
  assert.deepEqual(rpcCalls.at(-1), {
    name: 'queue_subscription_webhook_alert',
    params: { p_test: false, p_recipient: 'ops@example.test' },
  });
});
