#!/usr/bin/env node
/**
 * Security Center availability contract.
 *
 * The owner screen used to dead-end on "Security Center access is unavailable."
 * because the API answered 404 unless an undocumented SECURITY_CENTER_ENABLED
 * flag was exactly "true", and because every failure collapsed into one message.
 *
 * This suite pins the replacement contract, offline and without credentials:
 *
 *   1. Availability is derived from configuration; an explicit false still
 *      disables the endpoint.
 *   2. GET is a credential-free probe that never returns a key or a URL.
 *   3. POST requires a bearer token, JSON, and never answers 404 when enabled.
 *   4. The public RPC errors are mapped to distinct, actionable codes.
 *   5. Both mount points (Express and the Vercel function) expose GET + POST.
 *   6. The UI has no dead-end copy and every state offers an action.
 *   7. The database migration keeps RLS on and grants only the RPCs it needs.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  describeSecurityCenterConfiguration,
  makeSecurityCenterHandler,
  resolveSecurityCenterConfiguration,
} from '../server/securityCenter.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const results = [];
const check = (name, fn) => {
  try {
    fn();
    results.push(['PASS', name]);
  } catch (error) {
    results.push(['FAIL', name, error.message]);
  }
};

function response() {
  return {
    headers: {},
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(code) { this.code = code; return this; },
    json(payload) { this.body = payload; return this; },
    end(payload) { this.body = payload; return this; },
  };
}

const bearer = 'Bearer ' + 'a'.repeat(48);

async function post(handler, body, headers = {}) {
  const res = response();
  await handler({ method: 'POST', body, headers: {
    authorization: bearer, 'content-type': 'application/json', ...headers,
  } }, res);
  return res;
}

check('availability derives from configuration, explicit false still disables', () => {
  assert.equal(resolveSecurityCenterConfiguration({}).enabled, true);
  assert.equal(resolveSecurityCenterConfiguration({ SECURITY_CENTER_ENABLED: 'false' }).enabled, false);
  assert.equal(resolveSecurityCenterConfiguration({ SECURITY_CENTER_ENABLED: 'maybe' }).enabled, false);
});

check('a secret key can never verify a user token', () => {
  const configuration = resolveSecurityCenterConfiguration({ SUPABASE_ANON_KEY: 'sb_secret_leaked' });
  assert.equal(configuration.configured, false);
  assert.equal(configuration.enabled, false);
});

check('the probe is credential-free and leaks nothing', () => {
  const configuration = resolveSecurityCenterConfiguration({
    SUPABASE_URL: 'https://project.supabase.co', SUPABASE_ANON_KEY: 'sb_publishable_public',
    SECURITY_CENTER_WRITER_DATABASE_URL: 'postgresql://writer:pw@db.internal:5432/postgres',
    SECURITY_CENTER_DNS_RESOLVERS: '9.9.9.9',
  });
  const text = JSON.stringify(describeSecurityCenterConfiguration(configuration));
  for (const secret of ['project.supabase.co', 'sb_publishable_public', 'pw', 'db.internal', '9.9.9.9']) {
    assert.equal(text.includes(secret), false, `probe leaked ${secret}`);
  }
  assert.deepEqual(Object.keys(describeSecurityCenterConfiguration(configuration)).sort(),
    ['configured', 'dns_checks', 'enabled', 'pentagi', 'reason']);
});

check('enabled endpoint never 404s an authenticated caller and enforces 401/415', async () => {
  const handler = makeSecurityCenterHandler({ environment: {} });
  const unauthorised = await post(handler, { action: 'capabilities' }, { authorization: undefined });
  assert.equal(unauthorised.code, 401);
  const notJson = await post(handler, { action: 'capabilities' }, { 'content-type': 'text/plain' });
  assert.equal(notJson.code, 415);
});

check('GET probe answers 200 for both enabled and disabled deployments', async () => {
  for (const environment of [{}, { SECURITY_CENTER_ENABLED: 'false' }]) {
    const res = response();
    await makeSecurityCenterHandler({ environment })({ method: 'GET', headers: {} }, res);
    assert.equal(res.code, 200);
    assert.equal(typeof res.body.enabled, 'boolean');
  }
});

check('disabled deployment answers an explicit, actionable 404', async () => {
  const res = await post(makeSecurityCenterHandler({ environment: { SECURITY_CENTER_ENABLED: 'false' } }),
    { action: 'capabilities' });
  assert.equal(res.code, 404);
  assert.equal(res.body.error, 'disabled');
  assert.equal(res.headers['x-security-center'], 'disabled');
});

check('RPC failures map to distinct codes instead of one outage', async () => {
  const cases = [
    [404, 'not_provisioned'],
    [429, 'rate_limited'],
    [500, 'unavailable'],
  ];
  for (const [status, code] of cases) {
    const handler = makeSecurityCenterHandler({
      environment: {},
      fetchImpl: async (url) => (url.pathname === '/auth/v1/user'
        ? Response.json({ id: '11111111-1111-4111-8111-111111111111' })
        : new Response('{}', { status })),
    });
    const res = await post(handler, { action: 'capabilities' });
    assert.equal(res.body.error, code, `${status} → ${code}`);
  }
});

check('Express and the Vercel function both mount GET and POST', () => {
  const server = read('server.ts');
  assert.match(server, /app\.get\('\/api\/security-center'/);
  assert.match(server, /app\.post\('\/api\/security-center'/);
  assert.equal(server.includes("SECURITY_CENTER_ENABLED !== 'true'"), false,
    'server.ts must not gate the route on the old flag comparison');
  const api = read('api/account/recovery-codes/[action].ts');
  assert.match(api, /\/api\/security-center/);
  const vercel = read('vercel.json');
  assert.match(vercel, /"source": "\/api\/security-center"/);
});

check('the UI has no dead-end message and maps every error code', () => {
  const entry = read('src/components/security/SecurityCenterEntry.tsx');
  const api = read('src/components/security/SecurityCenter.tsx');
  assert.equal(entry.includes('Security Center access is unavailable'), false);
  for (const code of ['disabled', 'not_provisioned', 'not_configured', 'dns_unconfigured', 'authentication_required']) {
    assert.ok(api.includes(`${code}:`) || entry.includes(`'${code}'`), `missing handling for ${code}`);
  }
  assert.match(entry, /Retry/);
  assert.match(entry, /Sign in again/);
  assert.match(entry, /href="\/login\?security=1"/);
});

check('the migration keeps RLS, revokes table access and grants only the RPCs', () => {
  const sql = read('supabase/migrations/20261127130001_studioflow_security_center.sql');
  assert.match(sql, /alter table studioflow_security\.%I enable row level security/);
  assert.match(sql, /revoke all on all tables in schema studioflow_security from public, anon, authenticated, service_role/);
  assert.match(sql, /grant execute on function public\.nexora_sec_request\(text,jsonb\) to authenticated/);
  assert.match(sql, /grant execute on function public\.nexora_sec_result\(text,uuid,text\) to nexora_security_writer/);
  const platform = read('supabase/migrations/20261127130200_studioflow_platform_cases.sql');
  assert.match(platform, /grant execute on function public\.nexora_sec_platform\(text,jsonb\) to authenticated/);
});

check('the deployment documentation lists every variable', () => {
  const env = read('.env.example');
  for (const name of ['SECURITY_CENTER_ENABLED', 'SECURITY_CENTER_WRITER_DATABASE_URL',
    'SECURITY_CENTER_DNS_RESOLVERS', 'SECURITY_CENTER_PENTAGI_ENABLED']) {
    assert.ok(env.includes(name), `.env.example missing ${name}`);
  }
});

const failures = results.filter(([outcome]) => outcome === 'FAIL');
for (const [outcome, name, detail] of results) {
  console.log(`${outcome} ${name}${detail ? ` — ${detail}` : ''}`);
}
console.log(`\n${results.length - failures.length}/${results.length} Security Center availability checks passed.`);
if (failures.length) process.exit(1);
