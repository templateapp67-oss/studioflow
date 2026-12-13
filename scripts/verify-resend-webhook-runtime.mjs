import assert from 'node:assert/strict';
import { build } from 'esbuild';

const settings = {
  SUPABASE_URL: 'https://fixture.supabase.test',
  SUPABASE_SERVICE_ROLE_KEY: 'fixture-service-role',
  RESEND_WEBHOOK_SECRET: 'whsec_fixture_only_not_a_real_secret',
};
let rpcResult = 'processed';
let rpcError = null;
const rpcCalls = [];
globalThis.fetch = async () => {
  assert.fail('the Resend webhook fixture must not make network requests');
};
globalThis.__resendWebhookDb = {
  rpc: async (name, args) => {
    rpcCalls.push({ name, args });
    return { data: rpcResult, error: rpcError };
  },
};
globalThis.Deno = {
  env: { get: name => settings[name] || '' },
  serve: handler => { globalThis.__resendWebhookHandler = handler; },
};

const bundle = await build({
  entryPoints: ['supabase/functions/resend-webhook/index.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  plugins: [{
    name: 'resend-webhook-runtime-fixtures',
    setup(builder) {
      builder.onResolve({ filter: /^npm:svix@1$/ }, () => ({ path: 'svix', namespace: 'fixture' }));
      builder.onResolve({ filter: /^npm:@supabase\/supabase-js@/ }, () => ({ path: 'supabase', namespace: 'fixture' }));
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => {
        if (args.path === 'svix') return {
          loader: 'js',
          contents: "export class Webhook { constructor(signingSecret) { this.signingSecret = signingSecret; } verify(raw, headers) { if (!this.signingSecret || headers['svix-signature'] !== 'valid-fixture-signature') throw new Error('invalid fixture signature'); return JSON.parse(raw); } }",
        };
        return { loader: 'js', contents: 'export function createClient(){ return globalThis.__resendWebhookDb; }' };
      });
    },
  }],
});
await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const handler = globalThis.__resendWebhookHandler;
assert.equal(typeof handler, 'function');

const event = {
  type: 'email.delivered',
  created_at: '2030-01-01T10:00:00.000Z',
  data: { email_id: 'resend_email_123', to: [' QA@Example.test ', 'ignored@example.test'] },
};
const request = (body = event, headers = {}, method = 'POST') => new Request(
  'https://example.test/functions/v1/resend-webhook',
  {
    method,
    headers: {
      'content-type': 'application/json',
      'svix-id': 'evt_fixture_123',
      'svix-timestamp': '1893492000',
      'svix-signature': 'valid-fixture-signature',
      ...headers,
    },
    body: method === 'GET' ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
  },
);

let response = await handler(request(event, {}, 'GET'));
assert.equal(response.status, 405);
assert.equal(rpcCalls.length, 0);

for (const header of ['svix-id', 'svix-timestamp', 'svix-signature']) {
  response = await handler(request(event, { [header]: '' }));
  assert.equal(response.status, 401, `missing ${header} is rejected`);
  assert.equal(rpcCalls.length, 0);
}

response = await handler(request(event, { 'svix-signature': 'bad-signature' }));
assert.equal(response.status, 401);
assert.equal(rpcCalls.length, 0, 'unverified payloads never reach the database');

response = await handler(request({ type: 'email.opened', data: { email_id: 'ignored' } }));
assert.equal(response.status, 200);
assert.equal((await response.json()).ignored, true);
assert.equal(rpcCalls.length, 0);

response = await handler(request({ type: 'email.delivered', data: { to: ['qa@example.test'] } }));
assert.equal(response.status, 400);
assert.equal(rpcCalls.length, 0);

response = await handler(request(event));
assert.equal(response.status, 200);
assert.deepEqual(rpcCalls.at(-1), {
  name: 'studioflow_resend_process_event',
  args: {
    p_event_id: 'evt_fixture_123',
    p_event_type: 'email.delivered',
    p_resend_email_id: 'resend_email_123',
    p_recipient_email: 'qa@example.test',
    p_hard_bounce: false,
    p_event_data: {
      created_at: '2030-01-01T10:00:00.000Z',
      bounce_type: null,
      bounce_sub_type: null,
    },
  },
});
assert.equal((await response.json()).processed, true);

rpcResult = 'duplicate';
response = await handler(request(event));
assert.equal(response.status, 200);
assert.equal((await response.json()).duplicate, true);

rpcResult = null;
rpcError = { message: 'fixture db unavailable' };
response = await handler(request({
  type: 'email.bounced',
  data: { email_id: 'resend_email_456', to: ['qa@example.test'], bounce: { type: 'Permanent', subType: 'NoEmail' } },
}));
assert.equal(response.status, 500);
assert.equal(rpcCalls.at(-1).args.p_hard_bounce, true);
assert.equal(rpcCalls.at(-1).args.p_event_type, 'email.bounced');

rpcError = null;
response = await handler(request('x'.repeat(256 * 1024 + 1)));
assert.equal(response.status, 400);
console.log('PASS: actual Resend webhook handler routing for method, missing/bad signature, ignored/invalid events, normalized delivery, duplicate result, permanent bounce flag, retryable database response, and body-size cap. Svix verifier and DB are test doubles; no external webhook/provider was called.');
