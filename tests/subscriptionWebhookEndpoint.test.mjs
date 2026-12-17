import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { build } from 'esbuild';

const ownerId = '407225d2-7ef1-43b4-b243-4f375f5ed651';
const fixtureRequestKey = (suffix) => ['807225d2', '7ef1', '43b4', 'b243', `4f375f5ed65${suffix}`].join('-');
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
let verifiedUser;
let providerPaymentOverride;
let providerOrderOverride;
let operationSequence;
let providerCreatePayload;
let storageCalls;
let storageWrites;
let storageUploadFailure;
let adminAuthorized;
const originalFetch = globalThis.fetch;
const originalDeno = globalThis.Deno;

before(async () => {
  globalThis.Deno = {
    env: { get: (name) => env?.[name] },
    serve: (callback) => { handler = callback; },
  };
  globalThis.subscriptionWebhookTestClient = () => ({
    from(table) {
      assert.equal(table, 'app_admins', 'only the privileged webhook admin path queries the admin allowlist');
      let selectedUserId = null;
      return {
        select() { return this; },
        eq(column, value) { assert.equal(column, 'user_id'); selectedUserId = value; return this; },
        maybeSingle: async () => ({ data: adminAuthorized && selectedUserId === verifiedUser?.id ? { user_id: selectedUserId } : null, error: null }),
      };
    },
    auth: {
      getUser: async () => {
        authCalls++;
        return verifiedUser
          ? { data: { user: verifiedUser }, error: null }
          : { data: { user: null }, error: { code: 'fixture_invalid_user' } };
      },
    },
    rpc(name, params) {
      rpcCalls.push({ name, params });
      operationSequence.push(`rpc:${name}`);
      assert.ok(routes[name], `Unexpected RPC: ${name}`);
      const pending = Promise.resolve().then(() => routes[name](params));
      pending.abortSignal = (signal) => {
        assert.ok(signal instanceof AbortSignal);
        return pending;
      };
      return pending;
    },
    storage: {
      from(bucket) {
        return {
          createSignedUrl: async (path, expiresIn) => {
            storageCalls.push({ bucket, path, expiresIn });
            return { data: { signedUrl: `https://signed.example/${storageCalls.length}` }, error: null };
          },
          upload: async (path, bytes, options) => {
            storageWrites.push({ bucket, path, bytes: new Uint8Array(bytes), options });
            return storageUploadFailure
              ? { data: null, error: { message: 'fixture storage unavailable' } }
              : { data: { path }, error: null };
          },
          remove: async (paths) => {
            storageWrites.push({ bucket, remove: paths });
            return { data: paths, error: null };
          },
        };
      },
    },
  });
  globalThis.fetch = async (url, init = {}) => {
    const path = String(url).replace('https://api.razorpay.com/v1/', '');
    providerCalls.push(path);
    operationSequence.push(`provider:${path}`);
    if (providerError) throw providerError;
    if (providerStatus) return Response.json({ error: { code: 'BAD_REQUEST_ERROR' } }, { status: providerStatus });
    if (path === 'orders' && init.method === 'POST') {
      const created = JSON.parse(String(init.body));
      providerCreatePayload = created;
      return Response.json({ ...created, id: orderId, status: 'created', amount_paid: 0 });
    }
    if (path === `orders/${orderId}`) return Response.json(providerOrderOverride || providerOrder());
    if (path === `orders/${orderId}/payments`) return Response.json({ items: [captured] });
    if (path === `payments/${paymentId}`) return Response.json({ ...(providerPaymentOverride || captured), amount_refunded: amountRefunded });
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
  verifiedUser = null;
  providerPaymentOverride = null;
  providerOrderOverride = null;
  operationSequence = [];
  providerCreatePayload = null;
  storageCalls = [];
  storageWrites = [];
  storageUploadFailure = false;
  adminAuthorized = true;
  routes = {
    studioflow_is_salon_owner: () => ({ data: true, error: null }),
    studioflow_owner_billing: () => ({ data: { status: 'none', current_term: null }, error: null }),
    get_subscription_billing_profile_for_checkout: () => ({ data: {
      legal_name: 'Salon Invoice Fixture', gstin: '08AAAAA0000A1Z5',
      billing_address: 'Jaipur, Rajasthan', state_code: '08', postal_code: '302001',
    }, error: null }),
    studioflow_edge_rate_limit_claim: () => ({ data: { allowed: true }, error: null }),
    studioflow_activate_paid_subscription: () => ({ data: { success: true, duplicate: false }, error: null }),
    record_subscription_payment_attempt: () => ({ data: true, error: null }),
    claim_subscription_payment_success_email_job: () => ({ data: { claimed: false, status: 'sent' }, error: null }),
    get_subscription_invoice_email_document: () => ({ data: null, error: null }),
    enqueue_subscription_webhook: () => accepted(),
    enqueue_subscription_test_webhook: () => accepted(),
    claim_subscription_webhook_dispatch: () => ({ data: claims.shift() || null }),
    finish_subscription_webhook_dispatch: () => ({ data: true }),
    get_razorpay_subscription_mapping: () => ({ data: null }),
    requeue_subscription_webhook: () => ({ data: true, error: null }),
    queue_subscription_operational_alert: () => ({ data: true, error: null }),
    subscription_webhook_queue_health: () => ({
      data: { backlog: 0, oldest_pending_seconds: null, expired_leases: 0, dead_letter: 0 },
      error: null,
    }),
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
function ownerRequest(body, token = 'fixture-owner-token') {
  return handler(new Request(endpoint, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { origin, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  }));
}
function paymentCallbackSignature(id = paymentId, order = orderId, secret = 'fixture-api-key') {
  return createHmac('sha256', secret).update(`${order}|${id}`).digest('hex');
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
    retry_count: 1,
    payload_sha256: createHash('sha256').update(raw).digest('hex'),
  };
}
function liveActivationFixtures() {
  routes.studioflow_activate_paid_subscription = () => ({ data: { success: true } });
  routes.record_subscription_payment_attempt = () => ({ data: { id: ownerId } });
  routes.get_subscription_invoice_email_document = () => ({ data: { id: ownerId, pdf_storage_path: "fixture.pdf" } });
  routes.claim_subscription_payment_success_email_job = () => ({ data: { claimed: false, status: 'sent' } });
}

test('order creation binds server plan, amount, cycle and verified GST-inclusive tax snapshot before Razorpay create', async () => {
  verifiedUser = { id: ownerId, factors: [] };
  Object.assign(env, {
    SUBSCRIPTION_CHECKOUT_ENABLED: 'true',
    SUBSCRIPTION_LIVE_RELEASE_APPROVED: 'true',
    SUBSCRIPTION_INVOICE_ISSUANCE_ENABLED: 'true',
    SUBSCRIPTION_SUPPLIER_DETAILS_VERIFIED: 'true',
    SUBSCRIPTION_TAX_CLASSIFICATION_VERIFIED: 'true',
    SUBSCRIPTION_SUPPLIER_GSTIN: '08AAAAA0000A1Z5',
    SUBSCRIPTION_SUPPLIER_LEGAL_NAME: 'Nexora Test Supplier',
    SUBSCRIPTION_SUPPLIER_ADDRESS: 'Jaipur, Rajasthan',
    SUBSCRIPTION_SUPPLIER_STATE_CODE: '08',
    SUBSCRIPTION_SAC_CODE: '999729',
    SUBSCRIPTION_GST_RATE_BPS: '1800',
  });
  const order = {
    id: localOrderId, status: 'created', amount_paise: 99900, currency: 'INR',
    billing_snapshot: { state_code: '08' },
  };
  routes.studioflow_create_subscription_order = () => ({ data: order, error: null });
  routes.studioflow_snapshot_subscription_order = (params) => ({
    data: {
      workspace_owner_id: ownerId, workspace_id: ownerId, plan_key: 'lite',
      billing_period: 'days_30', amount_paise: 99900, currency: 'INR',
      tax: params.p_tax_snapshot,
    }, error: null,
  });
  routes.studioflow_claim_subscription_order = () => ({ data: { claimed: true, reclaimed: false }, error: null });
  routes.studioflow_bind_subscription_order = () => ({ data: true, error: null });
  const response = await ownerRequest({
    action: 'create_order', plan: 'lite', period: 'days_30',
    request_key: fixtureRequestKey('5'),
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.order_id, orderId);
  const snapshotCall = rpcCalls.find(({ name }) => name === 'studioflow_snapshot_subscription_order');
  assert.ok(snapshotCall);
  assert.equal(snapshotCall.params.p_owner_id, ownerId);
  assert.equal(snapshotCall.params.p_is_test, false);
  assert.equal(snapshotCall.params.p_tax_snapshot.status, 'verified');
  assert.equal(snapshotCall.params.p_tax_snapshot.gross_paise, 99900);
  assert.equal(snapshotCall.params.p_tax_snapshot.rate_bps, 1800);
  assert.equal(snapshotCall.params.p_tax_snapshot.supply_kind, 'intra_state');
  assert.equal(snapshotCall.params.p_tax_snapshot.supplier_gstin, '08AAAAA0000A1Z5');
  assert.equal(snapshotCall.params.p_tax_snapshot.taxable_paise +
    snapshotCall.params.p_tax_snapshot.cgst_paise +
    snapshotCall.params.p_tax_snapshot.sgst_paise, 99900);
  assert.deepEqual(providerCalls, ['orders']);
  assert.ok(operationSequence.indexOf('rpc:studioflow_snapshot_subscription_order') <
    operationSequence.indexOf('provider:orders'), 'persist the financial snapshot before creating the Razorpay order');
  assert.ok(operationSequence.indexOf('rpc:studioflow_snapshot_subscription_order') <
    operationSequence.indexOf('rpc:studioflow_claim_subscription_order'));
});

test('live checkout rejects malformed recipient billing before creating an order or contacting Razorpay', async () => {
  verifiedUser = { id: ownerId, factors: [] };
  Object.assign(env, {
    SUBSCRIPTION_CHECKOUT_ENABLED: 'true',
    SUBSCRIPTION_LIVE_RELEASE_APPROVED: 'true',
    SUBSCRIPTION_INVOICE_ISSUANCE_ENABLED: 'true',
    SUBSCRIPTION_SUPPLIER_DETAILS_VERIFIED: 'true',
    SUBSCRIPTION_TAX_CLASSIFICATION_VERIFIED: 'true',
    SUBSCRIPTION_SUPPLIER_GSTIN: '08AAAAA0000A1Z5',
    SUBSCRIPTION_SUPPLIER_LEGAL_NAME: 'Nexora Test Supplier',
    SUBSCRIPTION_SUPPLIER_ADDRESS: 'Jaipur, Rajasthan',
    SUBSCRIPTION_SUPPLIER_STATE_CODE: '08',
    SUBSCRIPTION_SAC_CODE: '999729',
    SUBSCRIPTION_GST_RATE_BPS: '1800',
  });
  routes.get_subscription_billing_profile_for_checkout = () => ({ data: {
    legal_name: 'Salon Invoice Fixture', gstin: null,
    billing_address: 'Jaipur, Rajasthan', state_code: '99', postal_code: '302001',
  }, error: null });
  const response = await ownerRequest({
    action: 'create_order', plan: 'lite', period: 'days_30',
    request_key: fixtureRequestKey('7'),
  });
  assert.equal(response.status, 422);
  assert.equal((await response.json()).error, 'RECIPIENT_BILLING_PROFILE_INVALID');
  assert.ok(!rpcCalls.some(({ name }) => name === 'studioflow_create_subscription_order'));
  assert.deepEqual(providerCalls, []);
});

test('Test checkout snapshots are isolated and do not assert or issue a tax invoice', async () => {
  verifiedUser = { id: ownerId, factors: [] };
  env.SUBSCRIPTION_RAZORPAY_MODE = 'test';
  env.SUBSCRIPTION_RAZORPAY_KEY_ID = 'rzp_test_fixture';
  const order = {
    id: localOrderId, status: 'created', amount_paise: 99900, currency: 'INR',
    billing_snapshot: {},
  };
  routes.studioflow_create_subscription_test_order = () => ({ data: order, error: null });
  routes.studioflow_snapshot_subscription_order = (params) => ({
    data: {
      workspace_owner_id: ownerId, workspace_id: ownerId, plan_key: 'lite',
      billing_period: 'days_30', amount_paise: 99900, currency: 'INR',
      tax: params.p_tax_snapshot,
    }, error: null,
  });
  routes.studioflow_claim_subscription_test_order = () => ({ data: { claimed: true, reclaimed: false }, error: null });
  routes.studioflow_bind_subscription_test_order = () => ({ data: true, error: null });
  const response = await ownerRequest({
    action: 'create_order', plan: 'lite', period: 'days_30',
    request_key: fixtureRequestKey('6'),
  });
  assert.equal(response.status, 200);
  const snapshotCall = rpcCalls.find(({ name }) => name === 'studioflow_snapshot_subscription_order');
  assert.equal(snapshotCall.params.p_is_test, true);
  assert.equal(snapshotCall.params.p_tax_snapshot.status, 'test_only');
  assert.equal(snapshotCall.params.p_tax_snapshot.rate_bps, null);
  assert.ok(!rpcCalls.some(({ name }) => name === 'studioflow_create_subscription_order' || name === 'studioflow_activate_paid_subscription'));
  assert.equal(providerCreatePayload.amount, 99900);
  assert.equal(providerCreatePayload.currency, 'INR');
  assert.equal(providerCreatePayload.notes.purpose, 'nexora_subscription_test');
  assert.equal(providerCreatePayload.notes.workspace_owner, ownerId);
});

test('canonical order status is owner-scoped, mode-scoped and returns only the approved status fields', async () => {
  verifiedUser = { id: ownerId, factors: [] };
  const ledgerOrder = {
    id: localOrderId, owner_id: ownerId, provider_order_id: orderId,
    provider_payment_id: paymentId, plan_key: 'lite', billing_period: 'days_30',
    amount_paise: 99900, currency: 'INR', status: 'captured',
    payment_attempt_status: 'captured', verified_at: '2026-12-14T00:00:00Z',
    workspace_term_id: localOrderId, private_billing_snapshot: { gstin: 'must-not-leak' },
  };
  routes.studioflow_subscription_order_status = () => ({ data: ledgerOrder, error: null });
  const live = await ownerRequest({ action: 'order_status', razorpay_order_id: orderId });
  assert.equal(live.status, 200);
  const liveBody = await live.json();
  assert.equal(liveBody.order.status, 'captured');
  assert.equal(liveBody.order.payment_attempt_status, 'captured');
  assert.equal(liveBody.order.amount_paise, 99900);
  assert.equal('owner_id' in liveBody.order, false);
  assert.equal('private_billing_snapshot' in liveBody.order, false);
  const liveRpc = rpcCalls.find(({ name }) => name === 'studioflow_subscription_order_status');
  assert.equal(liveRpc.params.p_owner_id, ownerId);
  assert.equal(liveRpc.params.p_is_test, false);

  env.SUBSCRIPTION_RAZORPAY_MODE = 'test';
  env.SUBSCRIPTION_RAZORPAY_KEY_ID = 'rzp_test_fixture';
  const testResponse = await ownerRequest({ action: 'order_status', razorpay_order_id: orderId });
  assert.equal(testResponse.status, 200);
  const testRpc = rpcCalls.filter(({ name }) => name === 'studioflow_subscription_order_status').at(-1);
  assert.equal(testRpc.params.p_is_test, true);
});

test('privileged webhook administration requires owner-scoped admin MFA and an independent server-side rate limit', async () => {
  verifiedUser = { id: ownerId, factors: [{ status: 'verified' }] };
  const aal2Token = `header.${Buffer.from(JSON.stringify({ aal: 'aal2' })).toString('base64url')}.signature`;
  routes.studioflow_edge_rate_limit_claim = () => ({ data: { allowed: true }, error: null });
  const request = {
    action: 'requeue_subscription_webhook',
    mode: 'live',
    provider_event_id: 'evt_fixture',
    reason_code: 'operator_review',
  };

  const allowed = await ownerRequest(request, aal2Token);
  assert.equal(allowed.status, 200);
  assert.deepEqual(await allowed.json(), { success: true, requeued: true });
  const adminQuota = rpcCalls.find(({ name, params }) => name === 'studioflow_edge_rate_limit_claim' && params.p_bucket_key === `subscription-admin:${ownerId}`);
  assert.deepEqual(adminQuota.params, {
    p_bucket_key: `subscription-admin:${ownerId}`,
    p_window_seconds: 600,
    p_max_attempts: 10,
  });
  const requeue = rpcCalls.find(({ name }) => name === 'requeue_subscription_webhook');
  assert.equal(requeue.params.p_actor, ownerId);
  assert.ok(!JSON.stringify(rpcCalls).includes(aal2Token), 'bearer credentials are never copied into database RPC parameters');

  routes.studioflow_edge_rate_limit_claim = (params) => ({
    data: { allowed: params.p_bucket_key !== `subscription-admin:${ownerId}` }, error: null,
  });
  const limited = await ownerRequest(request, aal2Token);
  assert.equal(limited.status, 429);
  assert.deepEqual(await limited.json(), { error: 'TOO_MANY_REQUESTS' });
  assert.equal(rpcCalls.filter(({ name }) => name === 'requeue_subscription_webhook').length, 1,
    'the denied admin operation never reaches the privileged webhook RPC');
});

test('invoice retry requires the authenticated owner to match the captured payment context', async () => {
  verifiedUser = { id: ownerId, factors: [] };
  routes.get_subscription_payment_context = () => ({
    data: { owner_id: '507225d2-7ef1-43b4-b243-4f375f5ed651', provider_reference: paymentId },
    error: null,
  });
  const response = await ownerRequest({ action: 'retry_invoice', payment_id: paymentId });
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'DOCUMENT_NOT_FOUND' });
  assert.deepEqual(storageCalls, []);
  assert.ok(!rpcCalls.some(({ name }) => name === 'reserve_subscription_invoice_number'));
  assert.deepEqual(providerCalls, []);
});

test('invoice retry reuses an already issued immutable invoice without reserving a second number', async () => {
  verifiedUser = { id: ownerId, factors: [] };
  routes.get_subscription_payment_context = () => ({
    data: { owner_id: ownerId, provider_reference: paymentId }, error: null,
  });
  routes.get_subscription_invoice_email_document = () => ({
    data: { id: localOrderId, invoice_number: 'NEXORA/2026-27/000001', pdf_storage_path: `live/${ownerId}/NEXORA-2026-27-000001.pdf` },
    error: null,
  });
  const response = await ownerRequest({ action: 'retry_invoice', payment_id: paymentId });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    success: true,
    status: 'issued',
    invoice_id: localOrderId,
    invoice_number: 'NEXORA/2026-27/000001',
    already_issued: true,
  });
  assert.equal(rpcCalls.filter(({ name }) => name === 'get_subscription_invoice_email_document').length, 1);
  assert.ok(!rpcCalls.some(({ name }) => name === 'reserve_subscription_invoice_number'));
});

test('invoice retry issues one private PDF from the verified immutable paid-order snapshot, independent of activation', async () => {
  verifiedUser = { id: ownerId, factors: [] };
  Object.assign(env, {
    SUBSCRIPTION_INVOICE_ISSUANCE_ENABLED: 'true',
    SUBSCRIPTION_SUPPLIER_DETAILS_VERIFIED: 'true',
    SUBSCRIPTION_TAX_CLASSIFICATION_VERIFIED: 'true',
  });
  const invoiceNumber = 'NEXORA/2026-27/000099';
  const grossPaise = 99900;
  const taxablePaise = 84661;
  const taxPaise = grossPaise - taxablePaise;
  const invoiceContext = {
    payment_event_id: 'ea3cb2dd-8a01-4fef-a9f4-6a2d483fda24',
    owner_id: ownerId,
    workspace_term_id: 'e1f57503-8c2f-42a2-8173-80c89dcb94d4',
    provider_payment_id: paymentId,
    provider_order_id: orderId,
    payment_amount_paise: grossPaise,
    payment_currency: 'INR',
    paid_at: '2026-12-14T06:00:00.000Z',
    plan_key: 'lite',
    plan_version: 3,
    billing_period: 'days_30',
    plan_price_paise: grossPaise,
    term_starts_at: '2026-12-14T06:00:00.000Z',
    term_ends_at: '2027-01-13T06:00:00.000Z',
    billing_profile_snapshot: {
      legal_name: 'Nexora Fixture Salon', gstin: null,
      billing_address: '14 Example Road, Jaipur, Rajasthan', state_code: '08', postal_code: '302001',
    },
    tax_snapshot: {
      status: 'verified', prices_include_tax: true, gross_paise: grossPaise,
      rate_bps: 1800, supply_kind: 'intra_state', supplier_gstin: '08AAAAA0000A1Z5',
      supplier_legal_name: 'NEXORA Test Supplier', supplier_address: 'Verified issuer address, Jaipur',
      supplier_state_code: '08', recipient_state_code: '08', sac_code: '999729',
      taxable_paise: taxablePaise, cgst_paise: Math.floor(taxPaise / 2),
      sgst_paise: taxPaise - Math.floor(taxPaise / 2), igst_paise: 0,
    },
  };
  routes.get_subscription_payment_context = () => ({
    data: { owner_id: ownerId, provider_reference: paymentId }, error: null,
  });
  routes.get_subscription_invoice_email_document = () => ({ data: null, error: null });
  routes.get_subscription_invoice_generation_context = (params) => {
    assert.equal(params.p_provider_payment_id, paymentId);
    return { data: invoiceContext, error: null };
  };
  routes.reserve_subscription_invoice_number = () => ({ data: invoiceNumber, error: null });
  routes.record_subscription_invoice = (params) => ({
    data: { id: localOrderId, invoice_number: params.p_invoice_number }, error: null,
  });

  invoiceContext.billing_profile_snapshot.legal_name = 'देवनागरी Salon';
  const unsupportedName = await ownerRequest({ action: 'retry_invoice', payment_id: paymentId });
  assert.equal(unsupportedName.status, 200);
  assert.deepEqual(await unsupportedName.json(), {
    success: false, status: 'pending', error: 'INVOICE_ISSUANCE_FAILED',
  });
  assert.ok(!rpcCalls.some(({ name }) => name === 'reserve_subscription_invoice_number'),
    'unsupported legal-name characters fail closed before reserving an invoice number');
  assert.equal(storageWrites.length, 0);

  invoiceContext.billing_profile_snapshot.legal_name = 'Nexora Fixture Salon';
  storageUploadFailure = true;
  const failedPdf = await ownerRequest({ action: 'retry_invoice', payment_id: paymentId });
  assert.equal(failedPdf.status, 200);
  assert.deepEqual(await failedPdf.json(), {
    success: false, status: 'pending', error: 'INVOICE_ISSUANCE_FAILED',
  });
  assert.equal(storageWrites.length, 1, 'the isolated storage fixture observed the failed private PDF upload');
  assert.ok(!rpcCalls.some(({ name }) => name === 'record_subscription_invoice'),
    'a failed PDF upload never records an issued invoice');
  assert.ok(!rpcCalls.some(({ name }) => name === 'studioflow_activate_paid_subscription'),
    'document retry failure never triggers a charge or activation operation');

  storageUploadFailure = false;
  storageWrites = [];
  const response = await ownerRequest({ action: 'retry_invoice', payment_id: paymentId });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    success: true, status: 'issued', invoice_id: localOrderId, invoice_number: invoiceNumber, already_issued: false,
  });
  assert.equal(storageWrites.length, 1);
  const [storedPdf] = storageWrites;
  assert.equal(storedPdf.bucket, 'subscription-invoices');
  assert.equal(storedPdf.path, `live/${ownerId}/NEXORA-2026-27-000099.pdf`);
  assert.equal(storedPdf.options.contentType, 'application/pdf');
  assert.equal(storedPdf.options.upsert, false);
  const pdfText = Buffer.from(storedPdf.bytes).toString('latin1').replace(/\\([()])/g, '$1');
  assert.match(pdfText, /NEXORA SUBSCRIPTION TAX INVOICE/);
  assert.match(pdfText, /Payment reference: pay_fixture/);
  assert.match(pdfText, /Razorpay order reference: order_fixture/);
  assert.match(pdfText, /Taxable amount: INR 846\.61/);
  assert.match(pdfText, /Total \(GST inclusive\): INR 999\.00/);
  const record = rpcCalls.find(({ name }) => name === 'record_subscription_invoice');
  assert.ok(record);
  assert.equal(record.params.p_payment_event_id, invoiceContext.payment_event_id);
  assert.equal(record.params.p_gross_paise, grossPaise);
  assert.equal(record.params.p_taxable_paise, taxablePaise);
  assert.equal(record.params.p_cgst_paise + record.params.p_sgst_paise + record.params.p_igst_paise +
    record.params.p_taxable_paise, grossPaise);
  assert.ok(!rpcCalls.some(({ name }) => name === 'studioflow_activate_paid_subscription'));
  assert.deepEqual(providerCalls, []);
});

test('invoice downloads are owner-scoped and mint short-lived signed URLs on repeat requests', async () => {
  verifiedUser = { id: ownerId, factors: [] };
  const invoiceId = '8ea72405-aa68-4a99-8d08-1dafa122527c';
  routes.get_subscription_invoice_download = (params) => {
    assert.equal(params.p_owner_id, ownerId);
    assert.equal(params.p_invoice_id, invoiceId);
    return { data: { bucket: 'subscription-invoices', path: `live/${ownerId}/NEXORA-2026-27-000001.pdf`, environment: 'live' }, error: null };
  };
  const first = await ownerRequest({ action: 'download_invoice', document_id: invoiceId });
  const second = await ownerRequest({ action: 'download_invoice', document_id: invoiceId });
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  const firstResult = await first.json();
  const secondResult = await second.json();
  assert.equal(firstResult.expires_in, 60);
  assert.equal(secondResult.expires_in, 60);
  assert.notEqual(firstResult.signed_url, secondResult.signed_url, 'repeat downloads must mint fresh short-lived URLs');
  assert.deepEqual(storageCalls.map(call => call.expiresIn), [60, 60]);
  assert.ok(storageCalls.every(call => call.bucket === 'subscription-invoices' && call.path.startsWith(`live/${ownerId}/`)));

  routes.get_subscription_invoice_download = () => ({ data: null, error: null });
  const notOwned = await ownerRequest({ action: 'download_invoice', document_id: invoiceId });
  assert.equal(notOwned.status, 404);
  assert.equal(storageCalls.length, 2);
});

test('invoice download refuses document paths outside the authenticated owner private prefix', async () => {
  verifiedUser = { id: ownerId, factors: [] };
  routes.get_subscription_invoice_download = () => ({
    data: { bucket: 'subscription-invoices', path: 'live/other-owner/NEXORA-2026-27-000001.pdf', environment: 'live' },
    error: null,
  });
  const response = await ownerRequest({ action: 'download_invoice', document_id: ownerId });
  assert.equal(response.status, 404);
  assert.deepEqual(storageCalls, []);
});

test('owner callback rejects a forged Razorpay signature before fetching payment or activating', async () => {
  verifiedUser = { id: ownerId, factors: [] };
  const response = await ownerRequest({
    action: 'verify_payment', razorpay_order_id: orderId,
    razorpay_payment_id: paymentId, razorpay_signature: '0'.repeat(64),
  });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error, 'INVALID_PAYMENT_SIGNATURE');
  assert.deepEqual(providerCalls, [`orders/${orderId}`]);
  assert.ok(!rpcCalls.some(({ name }) => name === 'studioflow_activate_paid_subscription'));
});

test('owner callback rejects a provider order belonging to a different tenant', async () => {
  verifiedUser = { id: ownerId, factors: [] };
  providerOrderOverride = {
    ...providerOrder(),
    notes: { ...providerOrder().notes, workspace_owner: '507225d2-7ef1-43b4-b243-4f375f5ed652' },
  };
  const response = await ownerRequest({
    action: 'verify_payment', razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: paymentCallbackSignature(),
  });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, 'ORDER_ACCESS_DENIED');
  assert.deepEqual(providerCalls, [`orders/${orderId}`]);
  assert.ok(!rpcCalls.some(({ name }) => name === 'studioflow_activate_paid_subscription'));
});

test('owner callback rejects provider amount/order mismatch without recording or activating', async () => {
  verifiedUser = { id: ownerId, factors: [] };
  providerPaymentOverride = { ...captured, amount: 1 };
  const response = await ownerRequest({
    action: 'verify_payment', razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: paymentCallbackSignature(),
  });
  assert.equal(response.status, 500);
  assert.equal((await response.json()).error, 'SUBSCRIPTION_ORDER_RECEIPT_INVALID');
  assert.deepEqual(providerCalls, [`orders/${orderId}`, `payments/${paymentId}`, `orders/${orderId}`]);
  assert.ok(!rpcCalls.some(({ name }) => name === 'studioflow_activate_paid_subscription' || name === 'record_subscription_payment_attempt'));
});

test('owner callback rejects wrong payment currency and mismatched provider order without activation', async () => {
  verifiedUser = { id: ownerId, factors: [] };
  providerPaymentOverride = { ...captured, currency: 'USD' };
  let response = await ownerRequest({
    action: 'verify_payment', razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: paymentCallbackSignature(),
  });
  assert.equal(response.status, 500);
  assert.equal((await response.json()).error, 'PAYMENT_NOT_VERIFIED');
  assert.ok(!rpcCalls.some(({ name }) => name === 'studioflow_activate_paid_subscription'));

  providerPaymentOverride = { ...captured, order_id: 'order_otherfixture' };
  response = await ownerRequest({
    action: 'verify_payment', razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: paymentCallbackSignature(),
  });
  assert.equal(response.status, 500);
  assert.equal((await response.json()).error, 'PAYMENT_NOT_VERIFIED');
  assert.ok(!rpcCalls.some(({ name }) => name === 'studioflow_activate_paid_subscription'));
});

test('valid captured owner callback activates through the idempotent RPC and replay remains duplicate-safe', async () => {
  verifiedUser = { id: ownerId, factors: [] };
  let effectiveActivations = 0;
  routes.studioflow_activate_paid_subscription = () => {
    effectiveActivations += 1;
    return { data: { success: true, duplicate: effectiveActivations > 1 }, error: null };
  };
  const body = {
    action: 'verify_payment', razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: paymentCallbackSignature(),
  };
  const first = await ownerRequest(body);
  assert.equal(first.status, 200);
  assert.equal((await first.json()).result.activation.success, true);
  const replay = await ownerRequest(body);
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).result.activation.duplicate, true);
  assert.equal(effectiveActivations, 2, 'the second RPC result is explicitly idempotent/duplicate');
  const activation = rpcCalls.filter(({ name }) => name === 'studioflow_activate_paid_subscription');
  assert.equal(activation.length, 2);
  assert.deepEqual(activation[0].params, {
    p_provider_order: orderId, p_provider_payment: paymentId,
    p_amount_paise: 99900, p_currency: 'INR',
  });
});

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

test('invalid live webhook signatures enqueue a deduplicated operational alert without changing the rejection response', async () => {
  env.SUBSCRIPTION_WEBHOOK_ALERT_EMAIL = 'ops@example.test';
  const response = await deliver(captureEvent, 'wrong-signing-key');
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: 'INVALID_WEBHOOK_SIGNATURE' });
  const alert = rpcCalls.find(({ name }) => name === 'queue_subscription_operational_alert');
  assert.deepEqual(alert.params, {
    p_alert_type: 'invalid_webhook_signature',
    p_test: false,
    p_recipient: 'ops@example.test',
  });
  assert.ok(!JSON.stringify(alert.params).includes(captureEvent), 'alerts never copy provider payloads or customer data');
  assert.ok(!rpcCalls.some(({ name }) => name === 'enqueue_subscription_webhook'));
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

test('stale or revoked bearer sessions fail before private database or provider work', async () => {
  // The Auth API's getUser response is the session authority; a cached JWT
  // that has been revoked/expired must not reach owner RPCs or Razorpay.
  verifiedUser = null;
  const response = await ownerRequest({ action: 'order_status', razorpay_order_id: orderId }, 'fixture-revoked-session');
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: 'INVALID_SESSION' });
  assert.equal(authCalls, 1);
  assert.deepEqual(rpcCalls, []);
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
  env.SUBSCRIPTION_WEBHOOK_ALERT_EMAIL = 'ops@example.test';
  liveActivationFixtures();
  routes.studioflow_activate_paid_subscription = () => ({ error: { code: 'fixture_unavailable' } });
  assert.equal((await deliver()).status, 200);
  claims.push(job());
  const response = await worker();
  assert.equal((await response.json()).dispatch_status, 'retry');
  assert.equal(rpcCalls.find(({ name }) => name === 'finish_subscription_webhook_dispatch').params.p_error, 'SUBSCRIPTION_ACTIVATION_FAILED');
  assert.ok(rpcCalls.some(({ name, params }) => name === 'queue_subscription_operational_alert' &&
    params.p_alert_type === 'paid_but_not_active'),
    'verified capture with failed activation emits the bounded paid-but-not-active alert');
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
  env.SUBSCRIPTION_WEBHOOK_ALERT_EMAIL = 'ops@example.test';
  assert.equal((await deliver(captureEvent, 'previous-fixture')).status, 401);
  assert.equal(rpcCalls.filter(({ name }) => name === 'enqueue_subscription_webhook').length, 0);
  assert.equal(rpcCalls.filter(({ name }) => name === 'queue_subscription_operational_alert').length, 1);
  env.SUBSCRIPTION_RAZORPAY_WEBHOOK_PREVIOUS_SECRET = 'previous-fixture';
  assert.equal((await deliver(captureEvent, 'previous-fixture')).status, 200);
  assert.equal(rpcCalls.filter(({ name }) => name === 'enqueue_subscription_webhook').length, 1);
  env.SUBSCRIPTION_RAZORPAY_WEBHOOK_SECRET = '';
  assert.equal((await deliver(captureEvent, 'previous-fixture')).status, 503);
  assert.equal(rpcCalls.filter(({ name }) => name === 'enqueue_subscription_webhook').length, 1);
});

test('alert failure cannot replace a completed queue-drain response', async () => {
  env.SUBSCRIPTION_WEBHOOK_ALERT_EMAIL = 'ops@example.test';
  routes.queue_subscription_webhook_alert = () => ({ error: { message: 'fixture unavailable' } });
  const response = await worker();
  assert.deepEqual(await response.json(), { processed: 0, failed: 0 });
  assert.equal(response.status, 200);
  assert.deepEqual(rpcCalls.find(({ name }) => name === 'queue_subscription_webhook_alert'), {
    name: 'queue_subscription_webhook_alert',
    params: { p_test: false, p_recipient: 'ops@example.test' },
  });
  assert.ok(rpcCalls.some(({ name }) => name === 'subscription_webhook_queue_health'),
    'the worker records backlog age, expired leases and dead-letter counts after draining');
});
