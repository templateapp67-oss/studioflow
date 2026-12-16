import assert from 'node:assert/strict';
import { sendTransactionalEmail } from '../supabase/functions/_shared/resendEmail.ts';

const originalFetch = globalThis.fetch;
const originalDeno = globalThis.Deno;
const values = { RESEND_API_KEY: 'fixture-resend-key', RESEND_FROM_EMAIL: 'billing@example.test' };
globalThis.Deno = { env: { get: (name) => values[name] } };

function createDb() {
  const calls = [];
  return {
    calls,
    from(table) {
      assert.equal(table, 'studioflow_email_suppressions');
      return {
        select() { return this; },
        eq(column, value) { assert.equal(column, 'email_address'); assert.equal(value, 'owner@example.test'); return this; },
        maybeSingle: async () => ({ data: null, error: null }),
      };
    },
    async rpc(name, params) {
      calls.push({ name, params });
      if (name === 'studioflow_email_claim') return { data: { claimed: true }, error: null };
      if (name === 'studioflow_email_mark_failed') return { data: true, error: null };
      assert.fail('Unexpected email RPC ' + name);
    },
  };
}

const input = {
  eventKey: 'subscription-payment-success/fixture',
  kind: 'subscription_payment_success',
  recipientEmail: 'owner@example.test',
  paymentId: 'pay_fixture',
  content: { subject: 'Payment received', html: '<p>Payment received</p>', text: 'Payment received' },
};

try {
  const db = createDb();
  globalThis.fetch = async () => { throw new DOMException('simulated network interruption', 'NetworkError'); };
  const network = await sendTransactionalEmail(db, input);
  assert.equal(network.success, false);
  assert.equal(network.accepted, true, 'temporary delivery failure remains queued rather than becoming a successful delivery');
  assert.equal(network.delivered, false);
  assert.match(network.error, /retry is queued/);
  assert.deepEqual(db.calls.find(({ name }) => name === 'studioflow_email_mark_failed').params, {
    p_event_key: input.eventKey,
    p_error_code: 'network_or_timeout',
    p_retryable: true,
  });
  assert.ok(!db.calls.some(({ name }) => /charge|order|activate/i.test(name)),
    'notification outage cannot create, retry or capture a charge');

  const providerDb = createDb();
  globalThis.fetch = async () => Response.json({ name: 'provider_unavailable' }, { status: 503 });
  const provider = await sendTransactionalEmail(providerDb, input);
  assert.equal(provider.success, false);
  assert.equal(provider.retryable, true);
  assert.equal(provider.delivered, false);
  assert.deepEqual(providerDb.calls.find(({ name }) => name === 'studioflow_email_mark_failed').params, {
    p_event_key: input.eventKey,
    p_error_code: 'provider_unavailable',
    p_retryable: true,
  });
  console.log('PASS: simulated network interruption and provider 503 are retained as retryable email failures; neither is reported delivered or mutates payment/order state.');
} finally {
  globalThis.fetch = originalFetch;
  if (originalDeno === undefined) delete globalThis.Deno;
  else globalThis.Deno = originalDeno;
}
