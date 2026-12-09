import assert from 'node:assert/strict';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync('supabase/functions/studioflow-auth-email-hook/index.ts', 'utf8');
const signingKey = Buffer.from('synthetic-hooks-only-fixture-key');
const secret = signingKey.toString('base64');
const signature = (id, timestamp, raw) =>
  createHmac('sha256', signingKey).update(`${id}.${timestamp}.${raw}`).digest('base64');

// Adapter for the Deno-only module. Authenticate the exact body using the
// Standard Webhooks signature format without sending requests to any provider.
class Webhook {
  constructor(value) { assert.equal(value, secret); }
  verify(raw, headers) {
    const expected = Buffer.from(`v1,${signature(headers['webhook-id'], headers['webhook-timestamp'], raw)}`);
    const actual = Buffer.from(headers['webhook-signature'] || '');
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw new Error('Invalid signature');
    return JSON.parse(raw);
  }
}

const requests = [];
const deadlines = [];
const errors = [];
let handler;
let providerStatus = 200;
let networkFailure = false;
const settings = {
  SEND_EMAIL_HOOK_SECRET: `v1,whsec_${secret}`,
  RESEND_API_KEY: 'test-api-key',
  RESEND_FROM_EMAIL: 'NEXORA <notifications@example.test>',
  APP_BASE_URL: 'https://app.example.test',
  SUPABASE_URL: 'https://auth.example.test',
};
const { outputText } = ts.transpileModule(source.replace(/^import .*;$/gm, ''), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
});
vm.runInNewContext(outputText, {
  Webhook, URL, Response,
  safeLogger: { error: (...fields) => errors.push(fields) },
  AbortSignal: { timeout: (ms) => {
    deadlines.push(ms);
    return AbortSignal.timeout(ms);
  } },
  Deno: { env: { get: (name) => settings[name] }, serve: (fn) => { handler = fn; } },
  fetch: async (url, options) => {
    if (networkFailure) throw new TypeError('network unavailable');
    requests.push({ url, ...options, body: JSON.parse(options.body) });
    return Response.json(providerStatus === 200
      ? { id: 'fixture-email' }
      : { name: providerStatus === 429 ? 'rate_limit_exceeded' : 'validation_error', message: 'provider details for owner@example.test' }, { status: providerStatus });
  },
});

const post = (id, emailData, user, valid = true) => {
  const raw = JSON.stringify({ user, email_data: emailData });
  const timestamp = String(Math.floor(Date.now() / 1000));
  return handler(new Request('https://auth.example.test/functions/v1/studioflow-auth-email-hook', {
    method: 'POST',
    body: raw,
    headers: {
      'webhook-id': id,
      'webhook-timestamp': timestamp,
      'webhook-signature': valid ? `v1,${signature(id, timestamp, raw)}` : 'invalid',
    },
  }));
};

const signup = { email_action_type: 'signup', token: '012345' };
const owner = { email: 'owner@example.test' };
assert.equal((await post('signup-1', signup, owner, false)).status, 401);
assert.equal(requests.length, 0);
assert.equal((await post('signup-1', signup, owner)).status, 200);
assert.equal((await post('signup-1', signup, owner)).status, 200);
assert.equal(requests[0].url, 'https://api.resend.com/emails');
assert.deepEqual(requests[0].body.to, [owner.email]);
assert.match(requests[0].body.text, /012345/);
assert.equal(requests[0].headers['Idempotency-Key'], requests[1].headers['Idempotency-Key']);
assert.equal((await post('signup-2', { ...signup, token: '654321' }, owner)).status, 200);
assert.notEqual(requests[1].headers['Idempotency-Key'], requests[2].headers['Idempotency-Key']);

const changedOwner = { ...owner, new_email: 'new@example.test' };
const change = { email_action_type: 'email_change', token: '012345', token_new: '654321', token_hash: 'new-hash', token_hash_new: 'current-hash' };
assert.equal((await post('change-1', change, changedOwner)).status, 200);
assert.deepEqual(requests[3].body.to, [owner.email]);
assert.deepEqual(requests[4].body.to, [changedOwner.new_email]);
assert.match(requests[3].body.text, /token=current-hash/);
assert.match(requests[4].body.text, /token=new-hash/);
assert.equal(requests[3].signal, requests[4].signal, 'both sends share the hook deadline');
const incompleteChange = await post('change-incomplete', change, owner);
assert.equal((await incompleteChange.json()).error.http_code, 503);
assert.equal(requests.length, 5, 'an incomplete two-recipient event cannot send a partial confirmation');
assert.equal(JSON.stringify(errors.shift()), JSON.stringify([
  'Auth email hook: signed email payload could not be processed', { reason: 'incomplete_secure_email_change' },
]));
assert.equal((await post('change-single', { ...change, token_hash_new: '' }, changedOwner)).status, 200);
assert.deepEqual(requests[5].body.to, [changedOwner.new_email]);
assert.match(requests[5].body.text, /token=new-hash/);

for (const action of ['recovery', 'invite']) {
  const destination = 'https://app.example.test/login';
  assert.equal((await post(action, { email_action_type: action, token_hash: 'fixture-hash', redirect_to: destination }, owner)).status, 200);
  const link = new URL(requests.at(-1).body.text.split('continue: ').at(-1));
  assert.equal(link.origin, 'https://auth.example.test');
  assert.equal(link.pathname, '/auth/v1/verify');
  assert.equal(link.searchParams.get('type'), action);
  assert.equal(link.searchParams.get('redirect_to'), destination);
}

// Invalid signed codes must never reach the provider or leak credentials.
for (const [bad, kind, length, digits] of [
  [undefined, 'missing', null, false],
  ['', 'string', 0, false],
  ['12345678', 'string', 8, true],
  ['12a456', 'string', 6, false],
  [12345, 'number', null, false],
]) {
  const before = requests.length;
  const failure = await post('bad-code-' + before + '-' + String(length), {
    ...signup, token: bad, token_hash: 'fixture-secret-hash',
  }, owner);
  assert.equal((await failure.json()).error.http_code, 503);
  assert.equal(requests.length, before);
  assert.equal(JSON.stringify(errors.shift()), JSON.stringify([
    'Auth email hook: invalid verification code shape',
    { action: 'signup', codeKind: kind, codeLength: length, digitsOnly: digits, hasVerificationHash: true },
  ]));
  assert.equal(JSON.stringify(errors.shift()), JSON.stringify([
    'Auth email hook: signed email payload could not be processed', { reason: 'expected_six_digit_code' },
  ]));
  assert.equal(errors.length, 0);
}

providerStatus = 429;
const failure = await post('signup-failure', signup, owner);
assert.equal(failure.status, 503, 'transient provider rejections must use a retryable transport status');
assert.equal(failure.headers.get('retry-after'), 'true');
const failureBody = await failure.text();
assert.match(failureBody, /Temporary email delivery failure/);
assert.doesNotMatch(failureBody, /012345|test-api-key|owner@example/);
assert.equal(JSON.stringify(errors.shift()), JSON.stringify([
  'Auth email hook: Resend rejected delivery', { status: 429, providerCode: 'rate_limit_exceeded' },
]));

providerStatus = 403;
const permanentFailure = await post('signup-rejected', signup, owner);
assert.equal(permanentFailure.status, 200, 'permanent provider rejections must not trigger Auth retries');
assert.equal((await permanentFailure.json()).error.http_code, 503);
assert.equal(permanentFailure.headers.get('retry-after'), null);
assert.equal(JSON.stringify(errors.shift()), JSON.stringify([
  'Auth email hook: Resend rejected delivery', { status: 403, providerCode: 'validation_error' },
]));

providerStatus = 200;
networkFailure = true;
const networkError = await post('signup-network-error', signup, owner);
assert.equal(networkError.status, 503, 'network failures must use bounded Auth retries');
assert.equal(networkError.headers.get('retry-after'), 'true');
networkFailure = false;
assert.equal(deadlines.at(-1), 1200);
assert.ok(deadlines.every((ms) => ms === 1200));
console.log('PASS: signed Supabase Auth email OTP and resend, retry identity, email-change recipient pairing, shared deadline, and provider failure handling.');
