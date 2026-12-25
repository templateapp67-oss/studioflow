#!/usr/bin/env node
/**
 * Security Center hardening.
 *
 * The Security Center (owner/admin console at `/owner/security-center` and
 * `/admin/security-center`, served by `GET|POST /api/security-center`) was
 * already authenticated, AAL2-gated and RLS-isolated. Auditing the HTTP edge —
 * the part every request touches before any of that — found two gaps and pinned
 * them here:
 *
 *   1. **No budget.** Every POST costs one outbound Supabase `/auth/v1/user`
 *      verification and at least one PostgREST RPC on the deployment's behalf.
 *      Nothing bounded the rate at which a caller could drive that traffic, so
 *      attacker-chosen bearer strings amplified against the project's own Auth
 *      and PostgREST quotas. Both mounts now put the address behind the shared
 *      `rateLimit()` store (429 + Retry-After, 503 fail-closed when the store is
 *      unreachable) and the verified session behind `claimSecurityCenterUserBudget`.
 *   2. **Thin response envelope.** The route answered with only
 *      `Cache-Control` and `nosniff`. It now also pins CSP, CORP,
 *      `Referrer-Policy`, `X-Frame-Options`, `X-Permitted-Cross-Domain-Policies`
 *      and `Vary: Authorization`, so a JSON body or a report attachment is never
 *      sniffed, framed, cached or shared across callers.
 *
 * Coverage:
 *   A. The envelope is present on every answer class (probe, denial, validation
 *      failure, rate limit, outage, success, attachment) and never opens CORS.
 *   B. The per-session claim: allowed / denied / store-outage / unconfigured,
 *      keyed by the verified actor, and never reached by an unauthenticated
 *      request.
 *   C. Ordering: authentication, content type, size and schema are decided
 *      before any budget or RPC traffic is spent.
 *   D. The probe never discloses configuration values (only booleans).
 *   E. Both mounts wire the same limiter and the same budget claim, and the
 *      Vercel entry stays a thin action map.
 *   F. The database contract the endpoint relies on: every security-definer
 *      function pins `search_path`, no grant reaches `anon`, RPC grants stay on
 *      the intended roles, and the request RPC keeps its AAL2 gate.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';
import {
  applySecurityCenterHeaders,
  makeSecurityCenterHandler,
} from '../server/securityCenter.mjs';

const results = [];
let failures = 0;
const check = async (name, fn) => {
  try {
    await fn();
    results.push(['PASS', name]);
  } catch (error) {
    failures += 1;
    results.push(['FAIL', name, error?.message ?? String(error)]);
  }
};

const read = (path) => readFileSync(path, 'utf8');
const actor = '11111111-1111-4111-8111-111111111111';
const jobId = '22222222-2222-4222-8222-222222222222';

/** Bundles a TypeScript module so this suite can exercise the real code. */
const bundleDir = join('node_modules', '.cache', 'verify-security-center-hardening');
mkdirSync(bundleDir, { recursive: true });
let bundleCount = 0;
const loadModule = async (entry) => {
  const built = await build({
    entryPoints: [entry],
    bundle: true,
    platform: 'node',
    format: 'esm',
    packages: 'external',
    write: false,
    logLevel: 'silent',
  });
  const target = join(bundleDir, `${Date.now()}-${(bundleCount += 1)}.mjs`);
  writeFileSync(target, built.outputFiles[0].text);
  return import(pathToFileURL(join(process.cwd(), target)).href);
};

/* ------------------------------------------------------------------ harness */

function makeResponse() {
  const state = { status: 200, body: undefined, headers: {}, ended: false };
  const res = {
    status(code) { state.status = code; return res; },
    json(payload) { state.body = payload; return res; },
    end(payload) { state.body = payload; state.ended = true; return res; },
    setHeader(name, value) { state.headers[String(name).toLowerCase()] = String(value); },
    getHeader(name) { return state.headers[String(name).toLowerCase()]; },
  };
  return { res, state };
}

const enabledEnvironment = {
  SECURITY_CENTER_ENABLED: 'true',
  SECURITY_CENTER_SUPABASE_URL: 'https://fixture.supabase.co',
  SECURITY_CENTER_SUPABASE_PUBLIC_KEY: 'fixture-publishable-key',
};

const uuid = '33333333-3333-4333-8333-333333333333';

/**
 * Runs the real handler with a fake Supabase transport.
 *
 * @param {object} options
 * @param {string} [options.action]   parsed JSON body for POST
 * @param {string} [options.rawBody]  raw body (string) to send instead
 * @param {string} [options.method]
 * @param {object} [options.headers]
 * @param {object} [options.environment]
 * @param {(id: string) => Promise<object|null>} [options.userBudget]
 * @param {object} [options.reply]    PostgREST answer for the RPC
 */
async function call({
  action, rawBody, method = 'POST', headers = {}, environment = enabledEnvironment,
  userBudget = null, userBudgetLimit, reply = { ok: true }, authStatus = 200, authId = actor,
} = {}) {
  const calls = { auth: 0, rpc: [], budget: [] };
  const handler = makeSecurityCenterHandler({
    environment,
    ...(userBudget ? { userBudget: async (id) => { calls.budget.push(id); return userBudget(id); } } : {}),
    ...(userBudgetLimit ? { userBudgetLimit } : {}),
    resolverFactory: () => async () => { throw new Error('no DNS in this suite'); },
    writerFactory: async () => async () => ({ ok: true }),
    fetchImpl: async (url, config) => {
      if (String(url).endsWith('/auth/v1/user')) {
        calls.auth += 1;
        if (authStatus !== 200) return Response.json({ error: 'nope' }, { status: authStatus });
        return Response.json({ id: authId });
      }
      calls.rpc.push({ path: new URL(String(url)).pathname, body: JSON.parse(config.body) });
      return Response.json(reply);
    },
  });
  const { res, state } = makeResponse();
  const requestHeaders = { 'content-type': 'application/json', ...headers };
  if (method === 'POST' && !('authorization' in requestHeaders) && headers.authorization !== undefined) {
    requestHeaders.authorization = headers.authorization;
  }
  const req = {
    method,
    headers: requestHeaders,
    body: rawBody !== undefined ? rawBody : action === undefined ? undefined : action,
  };
  await handler(req, res);
  return { ...state, calls };
}

const AUTH = { authorization: 'Bearer ' + 'x'.repeat(40) };
const ENVELOPE = {
  'cache-control': 'private, no-store',
  'content-security-policy': "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'cross-origin-resource-policy': 'same-origin',
  'referrer-policy': 'no-referrer',
  vary: 'Authorization',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'x-permitted-cross-domain-policies': 'none',
};

/* ------------------------------------- A. envelope on every answer class */

const answers = {
  'probe 200': () => call({ method: 'GET', headers: {} }),
  'disabled 404': () => call({
    action: { action: 'list' }, headers: AUTH,
    environment: { ...enabledEnvironment, SECURITY_CENTER_ENABLED: 'false' },
  }),
  'missing token 401': () => call({ action: { action: 'list' }, headers: {} }),
  'rejected token 401': () => call({ action: { action: 'list' }, headers: AUTH, authStatus: 401 }),
  'wrong content type 415': () => call({
    action: { action: 'list' }, headers: { ...AUTH, 'content-type': 'text/plain' },
  }),
  'oversized 413': () => call({ action: { action: 'list', pad: 'x'.repeat(5000) }, headers: AUTH }),
  'unknown action 400': () => call({ action: { action: 'drop_tables' }, headers: AUTH }),
  'extra field 400': () => call({ action: { action: 'list', extra: 1 }, headers: AUTH }),
  'method 405': () => call({ method: 'PUT', headers: AUTH }),
  'success 200': () => call({ action: { action: 'list' }, headers: AUTH, reply: { domains: [] } }),
  'attachment 200': () => call({
    action: { action: 'report', id: uuid, format: 'pdf' }, headers: AUTH,
    reply: { id: uuid, completed_at: '2026-12-02T00:00:00Z', policy: 'dns_txt_presence_v1', code: 'dns_proof_present', hostname: 'salon.example.org', remediation: 'Keep the record.' },
  }),
  'budget 429': () => call({ action: { action: 'list' }, headers: AUTH, userBudget: async () => ({ allowed: false, retryAfterSeconds: 42 }) }),
  'budget outage 503': () => call({ action: { action: 'list' }, headers: AUTH, userBudget: async () => { throw new Error('store down'); } }),
};

for (const [label, run] of Object.entries(answers)) {
  await check(`response envelope is complete and CORS stays closed — ${label}`, async () => {
    const answer = await run();
    for (const [name, value] of Object.entries(ENVELOPE)) {
      assert.equal(answer.headers[name], value, `${label}: ${name}`);
    }
    assert.equal(answer.headers['access-control-allow-origin'], undefined, `${label}: no cross-origin read`);
    assert.equal(answer.headers['access-control-allow-credentials'], undefined, `${label}: no credentialed CORS`);
  });
}

await check('the envelope helper is idempotent and reports every pinned header', () => {
  const { res, state } = makeResponse();
  applySecurityCenterHeaders(res);
  applySecurityCenterHeaders(res);
  assert.deepEqual(state.headers, ENVELOPE);
});

/* ------------------------------- B. per-session budget on the verified actor */

await check('an allowed session claim reaches the RPC exactly once', async () => {
  const answer = await call({ action: { action: 'list' }, headers: AUTH, userBudget: async () => ({ allowed: true, retryAfterSeconds: 60 }) });
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.calls.budget, [actor], 'the claim is keyed by the verified actor');
  assert.equal(answer.calls.rpc.length, 1);
});

await check('a denied session claim answers 429 with Retry-After and spends no RPC', async () => {
  const answer = await call({
    action: { action: 'list' }, headers: AUTH, userBudgetLimit: 60,
    userBudget: async () => ({ allowed: false, retryAfterSeconds: 42 }),
  });
  assert.equal(answer.status, 429);
  assert.equal(answer.body.code, 'rate_limited');
  assert.equal(answer.body.error, 'rate_limited');
  assert.equal(answer.body.retryAfterSeconds, 42);
  assert.equal(answer.headers['retry-after'], '42');
  assert.equal(answer.headers['ratelimit-limit'], '60');
  assert.equal(answer.headers['ratelimit-remaining'], '0');
  assert.equal(answer.headers['ratelimit-reset'], '42');
  assert.equal(answer.calls.rpc.length, 0, 'a limited caller never reaches PostgREST');
  for (const [name, value] of Object.entries(ENVELOPE)) assert.equal(answer.headers[name], value, name);
});

await check('a rate-limit window without a usable reset still answers with a positive Retry-After', async () => {
  const answer = await call({
    action: { action: 'list' }, headers: AUTH,
    userBudget: async () => ({ allowed: false, retryAfterSeconds: 0 }),
  });
  assert.equal(answer.status, 429);
  assert.equal(answer.headers['retry-after'], '60', 'falls back to the 60s window, never to 0');
});

await check('a configured-but-unreachable budget store fails closed without spending an RPC', async () => {
  const answer = await call({
    action: { action: 'list' }, headers: AUTH,
    userBudget: async () => { throw new Error('ECONNREFUSED'); },
  });
  assert.equal(answer.status, 503);
  assert.equal(answer.body.code, 'rate_limit_unavailable');
  assert.equal(answer.body.retryable, true);
  assert.equal(answer.headers['retry-after'], '30');
  assert.equal(answer.calls.rpc.length, 0, 'fail closed, never open');
});

await check('without a shared store the handler keeps its documented behaviour', async () => {
  const answer = await call({ action: { action: 'list' }, headers: AUTH });
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.calls.budget, []);
  assert.equal(answer.calls.rpc.length, 1);
});

await check('the budget is never claimed for the credential-free probe or an unauthenticated request', async () => {
  const probe = await call({ method: 'GET', headers: {}, userBudget: async () => { throw new Error('must not be called'); } });
  assert.equal(probe.status, 200);
  const anonymous = await call({ action: { action: 'list' }, headers: {}, userBudget: async () => { throw new Error('must not be called'); } });
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.calls.auth, 0, 'the token grammar is checked before any network call');
});

/* -------------------------------- C. validation precedes auth, budget and RPC */

await check('cheap rejections spend no outbound verification and no budget', async () => {
  const wrongType = await call({ action: { action: 'list' }, headers: { ...AUTH, 'content-type': 'text/plain' }, userBudget: async () => { throw new Error('must not be called'); } });
  assert.equal(wrongType.status, 415);
  assert.equal(wrongType.calls.auth, 0);
  const oversized = await call({ action: { action: 'list', pad: 'x'.repeat(5000) }, headers: AUTH, userBudget: async () => { throw new Error('must not be called'); } });
  assert.equal(oversized.status, 413);
  const disabled = await call({ action: { action: 'list' }, headers: AUTH, environment: { ...enabledEnvironment, SECURITY_CENTER_ENABLED: 'false' }, userBudget: async () => { throw new Error('must not be called'); } });
  assert.equal(disabled.status, 404);
  assert.equal(disabled.calls.auth, 0);
});

await check('schema failures and SSRF-shaped input are rejected before the RPC', async () => {
  for (const body of [
    { action: 'claim', hostname: 'https://evil.example/x' },
    { action: 'claim', hostname: 'foo.localhost' },
    { action: 'claim', hostname: '127.0.0.1' },
    { action: 'claim' },
    { action: 'list', format: 'pdf' },
    { action: 'platform_create', ticket: 'INC-1', title: 'hi', summary: 'short', category: 'other', severity: 'low' },
    { action: 'platform_transition', ticket: 'INC-1', id: jobId, state: 'closed', version: 0 },
  ]) {
    const answer = await call({ action: body, headers: AUTH });
    assert.equal(answer.status, 400, JSON.stringify(body));
    assert.equal(answer.calls.rpc.length, 0, `${JSON.stringify(body)} never reaches PostgREST`);
  }
});

await check('one rejected token costs exactly one verification and nothing else', async () => {
  const answer = await call({ action: { action: 'list' }, headers: AUTH, authStatus: 401 });
  assert.equal(answer.status, 401);
  assert.equal(answer.calls.auth, 1);
  assert.equal(answer.calls.rpc.length, 0);
});

/* --------------------------------------------- D. the probe discloses booleans */

await check('the probe never returns a URL, key or connection string', async () => {
  const answer = await call({ method: 'GET', headers: {} });
  const body = JSON.stringify(answer.body);
  assert.deepEqual(Object.keys(answer.body).sort(), ['configured', 'dns_checks', 'enabled', 'pentagi', 'reason']);
  for (const secret of ['fixture.supabase.co', 'fixture-publishable-key', 'postgres', 'secret']) {
    assert.ok(!body.includes(secret), `probe body leaks ${secret}`);
  }
});

await check('the handler never reads a privileged Supabase key', () => {
  const source = read('server/securityCenter.mjs');
  assert.ok(!/SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SECRET_KEY/.test(source),
    'the proxy must verify with the publishable key only');
  assert.match(source, /(?:let|const) privilegedKey = \/\^sb_secret_\|service_role\//,
    'a privileged key is rejected when configured');
  assert.match(source, /!privilegedKey/, 'configuration drops to not-configured instead of using it');
});

/* ------------------------------- D2. the shared per-session budget module */

const budgetModule = await loadModule('server/securityCenterBudget.ts');

await check('the budget module returns null when no shared store is configured', async () => {
  const saved = { ...process.env };
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_SECRET_KEY;
  const original = globalThis.fetch;
  let network = 0;
  globalThis.fetch = async () => { network += 1; throw new Error('must not be called'); };
  try {
    assert.equal(await budgetModule.claimSecurityCenterUserBudget(actor), null);
    assert.equal(await budgetModule.claimSecurityCenterUserBudget(''), null, 'a missing actor is never claimed');
    assert.equal(network, 0, 'an unconfigured store never touches the network');
  } finally {
    globalThis.fetch = original;
    process.env = saved;
  }
});

await check('the budget module hashes the session and forwards the claim verbatim', async () => {
  const saved = { ...process.env };
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  delete process.env.STUDIOFLOW_DISABLE_DISTRIBUTED_RATE_LIMIT;
  const original = globalThis.fetch;
  const claims = [];
  let decision = { allowed: true, remaining: 59, retryAfterSeconds: 60 };
  globalThis.fetch = async (url, init) => {
    if (!String(url).endsWith('/rest/v1/rpc/studioflow_edge_rate_limit_claim')) throw new Error(`unexpected ${url}`);
    claims.push(JSON.parse(init.body));
    return Response.json(decision, { status: 200 });
  };
  try {
    assert.deepEqual(await budgetModule.claimSecurityCenterUserBudget(actor),
      { allowed: true, retryAfterSeconds: 60 });
    const sent = claims.at(-1);
    assert.match(sent.p_bucket_key, /^[0-9a-f]{64}$/, 'the bucket key is an opaque digest');
    assert.ok(!sent.p_bucket_key.includes(actor), 'no raw user id reaches the store');
    assert.equal(sent.p_window_seconds, 60);
    assert.equal(sent.p_max_attempts, 60);

    decision = { allowed: false, remaining: 0, retryAfterSeconds: 37 };
    assert.deepEqual(await budgetModule.claimSecurityCenterUserBudget(actor),
      { allowed: false, retryAfterSeconds: 37 });

    globalThis.fetch = async () => { throw new Error('ECONNREFUSED'); };
    await assert.rejects(() => budgetModule.claimSecurityCenterUserBudget(actor),
      'a configured-but-unreachable store throws so the handler can fail closed');
  } finally {
    globalThis.fetch = original;
    process.env = saved;
  }
});

/* --------------------------------------------------------- E. mount parity */

await check('both mounts budget the address and pass the per-session claim', () => {
  const express = read('server.ts');
  const vercel = read('api/account/recovery-codes/[action].ts');
  const limiter = /rateLimit\(\{ name: 'security-center', windowMs: 60_000, max: 60 \}\)/;
  assert.match(express, limiter, 'Express limiter');
  assert.match(vercel, limiter, 'Vercel limiter');
  for (const source of [express, vercel]) assert.match(source, /rateLimitLocalProbe\(\{ name: 'security-center-probe', windowMs: 60_000, max: 60 \}\)/);
  assert.match(vercel, /req.method === 'GET' \|\| req.method === 'HEAD' \? securityCenterProbeLimit : securityCenterLimit/);
  assert.match(express, /app\.get\('\/api\/security-center', securityCenterProbeLimit, securityCenterRoute\)/);
  assert.match(express, /app\.post\('\/api\/security-center', securityCenterLimit, securityCenterRoute\)/);
  assert.match(express, /userBudget: claimSecurityCenterUserBudget/);
  assert.match(vercel, /makeSecurityCenterHandler\(\{ userBudget: claimSecurityCenterUserBudget \}\)/);
  assert.match(vercel, /return limit\(req, res, \(\) => \{\s*void securityCenterHandler\(req, res\);/,
    'the Vercel case runs the limiter before the shared handler');
  assert.ok(vercel.split('\n').length <= 40, 'the Vercel entry stays a thin action map');
  assert.ok(!/SUPABASE_SERVICE_ROLE_KEY/.test(vercel), 'the entry never handles the service key itself');
});

await check('the rewrite and the shared budget module stay in place', () => {
  const config = JSON.parse(read('vercel.json'));
  assert.deepEqual(config.rewrites.find(({ source }) => source === '/api/security-center'), {
    source: '/api/security-center',
    destination: '/api/account/recovery-codes/security-center',
  });
  const budget = read('server/securityCenterBudget.ts');
  assert.match(budget, /hashBucketKey\('security-center-user', actorId\)/, 'the bucket identity is hashed');
  assert.match(budget, /windowSeconds: SECURITY_CENTER_USER_WINDOW_SECONDS/);
  assert.match(budget, /maxAttempts: SECURITY_CENTER_USER_MAX_ATTEMPTS/);
});

/* ------------------------------ F. the database contract the endpoint assumes */

const securityMigrations = [
  'supabase/migrations/20261127130001_studioflow_security_center.sql',
  'supabase/migrations/20261127130100_studioflow_security_maintenance.sql',
  'supabase/migrations/20261127130200_studioflow_platform_cases.sql',
  'supabase/migrations/20261127130300_studioflow_dns_watch.sql',
  'supabase/migrations/20261127130400_studioflow_platform_retention.sql',
];

await check('every security-definer function pins search_path', () => {
  for (const file of securityMigrations) {
    const sql = read(file);
    const definers = (sql.match(/security definer/g) ?? []).length;
    const pinned = (sql.match(/security definer[^$]*?set search_path\s*=\s*''/g) ?? []).length;
    assert.ok(definers > 0, `${file} declares no definer function?`);
    assert.equal(pinned, definers, `${file}: ${definers - pinned} definer function(s) without set search_path = ''`);
  }
});

await check('no security grant reaches anon and RPC execution stays on the intended roles', () => {
  for (const file of securityMigrations) {
    const sql = read(file);
    assert.ok(!/grant\s+[^;]*\bto\s+[^;]*\banon\b/i.test(sql), `${file} grants to anon`);
    assert.ok(!/grant\s+[^;]*\bto\s+[^;]*\bpublic\b/i.test(sql), `${file} grants to PUBLIC`);
  }
  const core = read(securityMigrations[0]);
  assert.match(core, /grant execute on function public\.nexora_sec_request\(text,jsonb\) to authenticated/);
  assert.match(core, /grant execute on function public\.nexora_sec_result\(text,uuid,text\) to nexora_security_writer/);
  assert.match(core, /revoke all on function public\.nexora_sec_result\(text,uuid,text\) from public,anon,authenticated,service_role/);
  const platform = read(securityMigrations[2]);
  assert.match(platform, /grant execute on function public\.nexora_sec_platform\(text,jsonb\) to authenticated/);
  const maintenance = read(securityMigrations[1]);
  assert.match(maintenance, /grant execute on function public\.nexora_sec_maintenance\(\) to nexora_security_maintenance/);
  assert.match(maintenance, /revoke all on function public\.nexora_sec_deactivate_tenant\(uuid,text\) from public,anon,authenticated,service_role/);
});

await check('the request RPC keeps the AAL2 gate and the tenant boundary', () => {
  const core = read(securityMigrations[0]);
  assert.match(core, /if not coalesce\(auth\.jwt\(\)->>'aal'='aal2',false\) or auth\.uid\(\) is null then/);
  assert.match(core, /create function studioflow_security\.owner_ok\(p_tenant uuid\)[\s\S]*?auth\.jwt\(\)->>'aal' = 'aal2'[\s\S]*?t\.website_owner_id = auth\.uid\(\)/);
  assert.match(core, /create function studioflow_security\.admin_ok\(p_permission text\)[\s\S]*?g\.expires_at > now\(\)/);
  assert.match(core, /revoke all on schema studioflow_security from public, anon, authenticated, service_role/);
  assert.match(core, /revoke all on all tables in schema studioflow_security from public, anon, authenticated, service_role/);
});

/* ------------------------------------------------------------------ report */

for (const [status, name, detail] of results) {
  if (status === 'FAIL') console.log(`x ${name}\n  ${detail}`);
}
const passed = results.filter(([status]) => status === 'PASS').length;
if (failures > 0) {
  console.log(`\nFAIL: Security Center hardening — ${passed}/${results.length} checks passed`);
  process.exit(1);
}
console.log(`PASS: Security Center hardening — ${passed}/${results.length} checks ` +
  '(response envelope on every answer class, per-session budget with fail-closed store, ' +
  'validation-before-cost ordering, probe disclosure, hashed per-session budget, mount parity, database contract).');
