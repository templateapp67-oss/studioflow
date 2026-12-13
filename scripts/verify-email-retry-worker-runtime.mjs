import assert from 'node:assert/strict';
import { build } from 'esbuild';

// Execute the real Edge Function module with only Supabase's client factory
// and the external Resend HTTP endpoint replaced by deterministic fixtures.
// No real credentials, provider requests, database writes, or customer data.
const settings = {};
let serveHandler = null;
let dbJobs = [];
let rpcCalls = [];
let sendStatus = 200;
let sendPayload = { id: 're_fixture_001' };
let sendRequests = [];

const db = {
  rpc: async (name, args) => {
    rpcCalls.push({ name, args });
    if (name === 'studioflow_email_claim_due') {
      return { data: dbJobs, error: null };
    }
    if (name === 'claim_subscription_payment_success_email_jobs') {
      return { data: [], error: null };
    }
    if (name === 'studioflow_email_mark_sent') return { data: true, error: null };
    if (name === 'studioflow_email_mark_failed') return { data: true, error: null };
    if (name === 'studioflow_email_mark_suppressed') return { data: true, error: null };
    throw new Error('Unexpected RPC in fixture: ' + name);
  },
  from(table) {
    return {
      select() { return this; },
      eq() { return this; },
      maybeSingle: async () => {
        assert.equal(table, 'studioflow_email_suppressions');
        return { data: null, error: null };
      },
    };
  },
  storage: {
    from() {
      return {
        download: async () => ({ data: null, error: { message: 'not used in this fixture' } }),
      };
    },
  },
};

globalThis.Deno = {
  env: { get: name => settings[name] ?? '' },
  serve: handler => { serveHandler = handler; },
};
globalThis.fetch = async (url, init = {}) => {
  assert.equal(url, 'https://api.resend.com/emails', 'worker contacts only the Resend email endpoint');
  sendRequests.push({ url, init });
  return new Response(JSON.stringify(sendPayload), {
    status: sendStatus,
    headers: { 'Content-Type': 'application/json' },
  });
};

const bundled = await build({
  entryPoints: ['supabase/functions/studioflow-email-retry/index.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  plugins: [{
    name: 'email-retry-worker-runtime-fixture',
    setup(builder) {
      builder.onResolve({ filter: /^npm:@supabase\/supabase-js@/ }, () => ({
        path: 'supabase-client-fixture',
        namespace: 'email-retry-fixture',
      }));
      builder.onLoad({ filter: /.*/, namespace: 'email-retry-fixture' }, () => ({
        loader: 'js',
        contents: 'export function createClient(){ return globalThis.__studioflowEmailRetryDb; }',
      }));
    },
  }],
});
globalThis.__studioflowEmailRetryDb = db;

async function importWorker(suffix) {
  const source = bundled.outputFiles[0].text + '\n// fixture variant: ' + suffix;
  const url = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
  return import(url);
}

// The function must refuse to boot when the private worker token is absent.
// This is a startup contract, not a request-time 401.
Object.assign(settings, {
  SUPABASE_URL: 'https://fixture.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'fixture-service-role',
  RESEND_API_KEY: 're_fixture_api_key_not_real',
  RESEND_FROM_EMAIL: 'NEXORA Test <qa@example.test>',
});
let startupError = null;
try {
  await importWorker('missing-worker-token');
} catch (error) {
  startupError = error;
}
assert.ok(startupError instanceof Error, 'missing worker token prevents function startup');
assert.match(startupError.message, /configuration is incomplete/i);
assert.equal(serveHandler, null, 'unconfigured worker never registers an HTTP handler');

// The complete configuration must boot and register the actual handler.
const workerToken = 'worker_fixture_token_12345678901234567890';
settings.EMAIL_RETRY_WORKER_TOKEN = '  ' + workerToken + '  ';
await importWorker('configured-worker');
assert.equal(typeof serveHandler, 'function', 'configured worker registers Deno.serve');

const makeJob = (overrides = {}) => ({
  event_key: 'booking-confirmation:fixture-booking-001',
  kind: 'booking_confirmation',
  booking_id: '71000000-0000-4000-8000-000000000001',
  recipient_email: 'qa@example.test',
  email_payload: {
    subject: 'Fixture booking confirmation',
    html: '<p>Fixture only</p>',
    text: 'Fixture only',
  },
  ...overrides,
});
const request = (method = 'POST', token = workerToken) =>
  new Request('https://fixture.supabase.co/functions/v1/studioflow-email-retry', {
    method,
    headers: token ? { 'x-email-worker-token': token } : {},
    body: method === 'GET' ? undefined : '{}',
  });

let response = await serveHandler(request('GET'));
assert.equal(response.status, 405, 'GET is not accepted');
assert.equal(rpcCalls.length, 0, 'method rejection does not claim jobs');

response = await serveHandler(request('POST', ''));
assert.equal(response.status, 401, 'missing worker token is rejected');
assert.equal(rpcCalls.length, 0, 'missing token does not reach the queue');

response = await serveHandler(request('POST', 'wrong-worker-token'));
assert.equal(response.status, 401, 'incorrect worker token is rejected');
assert.equal(rpcCalls.length, 0, 'unauthorized calls do not reach the queue');

dbJobs = [];
rpcCalls = [];
response = await serveHandler(request());
assert.equal(response.status, 200, 'the worker accepts the exact header after trimming its configured token');
assert.deepEqual(await response.json(), {
  processed: 0, accepted: 0, deferred: 0, subscriptionEmailJobs: 0,
});
assert.equal(rpcCalls[0]?.name, 'studioflow_email_claim_due');
assert.equal(rpcCalls[1]?.name, 'claim_subscription_payment_success_email_jobs');
assert.equal(sendRequests.length, 0, 'empty queue makes no provider request');

dbJobs = [makeJob()];
rpcCalls = [];
sendRequests = [];
sendStatus = 200;
sendPayload = { id: 're_fixture_accepted_001' };
response = await serveHandler(request());
assert.equal(response.status, 200);
assert.deepEqual(await response.json(), {
  processed: 1, accepted: 1, deferred: 0, subscriptionEmailJobs: 0,
});
const providerRequest = sendRequests[0];
assert.equal(providerRequest.init.method, 'POST');
assert.equal(providerRequest.init.headers.Authorization, 'Bearer re_fixture_api_key_not_real');
assert.equal(providerRequest.init.headers['Idempotency-Key'], 'nexora/booking-confirmation:fixture-booking-001');
const sentBody = JSON.parse(providerRequest.init.body);
assert.deepEqual(sentBody.to, ['qa@example.test']);
assert.equal(sentBody.from, 'NEXORA Test <qa@example.test>');
assert.equal(sentBody.subject, 'Fixture booking confirmation');
assert.equal(rpcCalls.some(call => call.name === 'studioflow_email_mark_sent'
  && call.args.p_event_key === 'booking-confirmation:fixture-booking-001'
  && call.args.p_resend_email_id === 're_fixture_accepted_001'), true,
'accepted Resend message is recorded against the claimed event key');

dbJobs = [makeJob({ event_key: 'booking-confirmation:fixture-retry-001' })];
rpcCalls = [];
sendRequests = [];
sendStatus = 503;
sendPayload = { name: 'service_unavailable' };
response = await serveHandler(request());
assert.equal(response.status, 200, 'a per-message provider failure is deferred, not a whole-batch crash');
assert.deepEqual(await response.json(), {
  processed: 1, accepted: 0, deferred: 1, subscriptionEmailJobs: 0,
});
const failed = rpcCalls.find(call => call.name === 'studioflow_email_mark_failed');
assert.equal(failed?.args.p_event_key, 'booking-confirmation:fixture-retry-001');
assert.equal(failed?.args.p_retryable, true, '5xx Resend failure is marked retryable');
assert.equal(failed?.args.p_error_code, 'service_unavailable');

dbJobs = [makeJob({ event_key: 'booking-confirmation:fixture-invalid-001', email_payload: {} })];
rpcCalls = [];
sendRequests = [];
sendStatus = 200;
response = await serveHandler(request());
assert.equal(response.status, 200);
assert.deepEqual(await response.json(), {
  processed: 1, accepted: 0, deferred: 1, subscriptionEmailJobs: 0,
});
const invalid = rpcCalls.find(call => call.name === 'studioflow_email_mark_failed');
assert.equal(invalid?.args.p_event_key, 'booking-confirmation:fixture-invalid-001');
assert.equal(invalid?.args.p_error_code, 'invalid_queued_payload');
assert.equal(invalid?.args.p_retryable, false, 'invalid payload is terminal and not retried');
assert.equal(sendRequests.length, 0, 'invalid queued payload never reaches Resend');

console.log('PASS: actual studioflow-email-retry Edge Function startup fail-closed token requirement, method/auth gates, empty queue, accepted Resend send with stable idempotency key and outbox acknowledgement, retryable provider 5xx handling, and terminal invalid-payload handling. Supabase and Resend are test doubles; no credentials or live provider/database calls were used.');
