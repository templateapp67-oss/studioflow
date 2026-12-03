import assert from 'node:assert/strict';
import test from 'node:test';
import {
  describeSecurityCenterConfiguration,
  makeSecurityCenterHandler,
  normalizeHostname,
  observeProof,
  resolveSecurityCenterConfiguration,
  sha256,
} from '../server/securityCenter.mjs';

const id = '11111111-1111-4111-8111-111111111111';
const token = 'nexora-v1=' + 'b'.repeat(64);

test('canonical FQDN accepts an exact hostname and rejects addresses, URL syntax and local names', () => {
  assert.equal(normalizeHostname('Salon.ABC.com.'), 'salon.abc.com');
  assert.equal(normalizeHostname('café.net'), 'xn--caf-dma.net');
  for (const input of ['https://abc.com', 'foo.com:443', 'foo.com/x', '*.abc.com',
    'foo.localhost', 'foo.internal', '127.0.0.1', '[::1]', ' metadata.abc.com', 'abc.com..']) {
    assert.equal(normalizeHostname(input), null, input);
  }
});

test('TXT proof resolves only the challenge name and compares the exact digest', async () => {
  assert.equal(await observeProof('my-salon.net', sha256(token), async name => {
    assert.equal(name, '_nexora-security.my-salon.net.');
    return [[token.slice(0, 20), token.slice(20)]];
  }), 'present');
  assert.equal(await observeProof('my-salon.net', sha256(token), async () => [['other']]), 'missing');
  assert.equal(await observeProof('my-salon.net', sha256(token), async () => {
    throw Object.assign(new Error(), { code: 'ETIMEOUT' });
  }), 'unavailable');
});

async function call(action, reply, resolver = async () => { throw new Error('Unexpected DNS lookup'); }) {
  const calls = [];
  const makeResponse = data => Response.json(data);
  const handler = makeSecurityCenterHandler({
    environment: {
      SECURITY_CENTER_ENABLED: 'true', SECURITY_CENTER_SUPABASE_URL: 'https://fixture.invalid',
      SECURITY_CENTER_SUPABASE_PUBLIC_KEY: 'fixture-public',
      SECURITY_CENTER_WRITER_DATABASE_URL: 'postgresql://writer:secret@fixture.invalid:5432/postgres',
      SECURITY_CENTER_DNS_RESOLVERS: '1.1.1.1',
    },
    resolverFactory: () => resolver,
    writerFactory: async () => async (action, itemId, outcome) => {
      calls.push(['writer', { action, itemId, outcome }]);
      return { id, state: 'completed' };
    },
    fetchImpl: async (url, config) => {
      calls.push([url.pathname, config]);
      if (url.pathname === '/auth/v1/user') return makeResponse({ id });
      return makeResponse(reply);
    },
  });
  const res = {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
    end(body) { this.body = body; return this; },
  };
  await handler({ method: 'POST', body: action, headers: {
    authorization: 'Bearer ' + 'x'.repeat(40), 'content-type': 'application/json',
  } }, res);
  return { res, calls };
}

test('tenant denial never issues a DNS request or privileged RPC', async () => {
  const { res, calls } = await call({ action: 'request', id, request_key: id }, { error: 'not_found' });
  assert.equal(res.code, 404);
  assert.equal(calls.length, 2);
});
test('fixed resolver result binds to verified actor and stored resource', async () => {
  const { res, calls } = await call({ action: 'request', id, request_key: id },
    { id, hostname: 'my-salon.net', proof_hash: sha256(token) }, async () => [[token]]);
  assert.equal(res.body.state, 'completed');
  assert.deepEqual(calls[2][1], {
    action: 'complete', itemId: id, outcome: 'present',
  });
  assert.equal(calls[1][1].headers.apikey, 'fixture-public');
});
test('custom target and injected result fields are rejected before network use', async () => {
  const { res, calls } = await call({ action: 'request', id, request_key: id, hostname: 'attacker.test' }, {});
  assert.equal(res.code, 400);
  assert.equal(calls.length, 0);
});
test('report is sent as a private attachment and cancellation never uses service role', async () => {
  const report = await call({ action: 'report', id }, { id });
  assert.match(report.res.headers['Content-Disposition'], /attachment/);
  assert.equal(report.res.headers['Cache-Control'], 'private, no-store');
  const cancel = await call({ action: 'cancel', id }, { id, state: 'cancelled' });
  assert.equal(cancel.res.body.state, 'cancelled');
  assert.equal(cancel.calls.length, 2);
});

test('PDF uses the same authenticated platform RPC and denied access returns no PDF',async()=>{
  const request={action:'platform_report',id,ticket:'SEC-123',format:'pdf'};
  const {res,calls}=await call(request,{id,ticket:'CASE-321',title:'Reviewed fixture'});
  assert.equal(calls[1][0],'/rest/v1/rpc/nexora_sec_platform');
  assert.equal(JSON.parse(calls[1][1].body).p_action,'report');
  assert.equal(res.headers['Content-Type'],'application/pdf');
  assert.equal(res.headers['Cache-Control'],'private, no-store');
  assert.match(res.body.toString('ascii'),/^%PDF-/);
  const denied=(await call(request,{error:'forbidden'})).res;
  assert.equal(denied.code,403);
  assert.equal(denied.headers['Content-Type'],undefined);
});


/* ------------------------------------------------------------------ */
/* Availability: the endpoint must never answer "404 because a flag was */
/* never documented". Availability is derived from configuration, and   */
/* the probe explains why a deployment is unavailable.                   */
/* ------------------------------------------------------------------ */

test('availability is derived from configuration instead of an undocumented flag', () => {
  const bare = resolveSecurityCenterConfiguration({});
  assert.equal(bare.enabled, true, 'a deployment with the public project identity is enabled');
  assert.equal(bare.configured, true);
  assert.equal(bare.dnsChecks, false, 'DNS jobs stay off without a writer + resolvers');
  assert.equal(bare.pentagi.enabled, false);

  assert.equal(resolveSecurityCenterConfiguration({ SECURITY_CENTER_ENABLED: 'false' }).enabled, false);
  assert.equal(resolveSecurityCenterConfiguration({ SECURITY_CENTER_ENABLED: 'off' }).enabled, false);
  assert.equal(resolveSecurityCenterConfiguration({ SECURITY_CENTER_ENABLED: 'unexpected-value' }).enabled, false,
    'an unrecognised value fails closed');

  const privileged = resolveSecurityCenterConfiguration({
    SUPABASE_URL: 'https://fixture.supabase.co', SUPABASE_ANON_KEY: 'sb_secret_do_not_use',
  });
  assert.equal(privileged.configured, false, 'a secret key must never verify end-user tokens');
  assert.equal(privileged.enabled, false);

  const configured = resolveSecurityCenterConfiguration({
    SUPABASE_URL: 'https://fixture.supabase.co',
    SUPABASE_ANON_KEY: 'sb_publishable_fixture',
    SECURITY_CENTER_WRITER_DATABASE_URL: 'postgresql://writer:secret@fixture.invalid:5432/postgres',
    SECURITY_CENTER_DNS_RESOLVERS: '9.9.9.9',
    SECURITY_CENTER_PENTAGI_ENABLED: 'false',
  });
  assert.equal(configured.enabled, true);
  assert.equal(configured.dnsChecks, true);
  assert.equal(configured.resolvers, '9.9.9.9');
});

test('the public probe reports booleans only and never leaks a key or a URL', () => {
  const configuration = resolveSecurityCenterConfiguration({
    SUPABASE_URL: 'https://fixture.supabase.co', SUPABASE_ANON_KEY: 'sb_publishable_fixture',
    SECURITY_CENTER_WRITER_DATABASE_URL: 'postgresql://writer:secret@fixture.invalid:5432/postgres',
    SECURITY_CENTER_DNS_RESOLVERS: '9.9.9.9',
  });
  const described = describeSecurityCenterConfiguration(configuration);
  const serialised = JSON.stringify(described);
  assert.equal(described.enabled, true);
  assert.equal(described.dns_checks, true);
  assert.equal(described.pentagi.autonomous, false);
  for (const secret of ['fixture.supabase.co', 'sb_publishable_fixture', 'secret', '9.9.9.9']) {
    assert.equal(serialised.includes(secret), false, `probe leaked ${secret}`);
  }
});

async function request(handler, { method = 'POST', body, headers = {} } = {}) {
  const res = {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.code = code; return this; },
    json(payload) { this.body = payload; return this; },
    end(payload) { this.body = payload; return this; },
  };
  await handler({ method, body, headers: {
    'content-type': 'application/json', authorization: 'Bearer ' + 'x'.repeat(40), ...headers,
  } }, res);
  return res;
}

test('GET is a credential-free deployment probe and disabled stays explicit', async () => {
  const enabled = makeSecurityCenterHandler({ environment: {} });
  const probe = await request(enabled, { method: 'GET', headers: { authorization: undefined } });
  assert.equal(probe.code, 200);
  assert.equal(probe.body.enabled, true);
  assert.equal(probe.body.configured, true);

  const disabled = makeSecurityCenterHandler({ environment: { SECURITY_CENTER_ENABLED: 'false' } });
  const off = await request(disabled, { method: 'GET' });
  assert.equal(off.body.enabled, false);
  const post = await request(disabled, { body: { action: 'capabilities' } });
  assert.equal(post.code, 404);
  assert.equal(post.body.error, 'disabled');
  assert.equal(post.headers['X-Security-Center'], 'disabled');
});

test('capabilities merges deployment state so the UI can explain itself', async () => {
  const handler = makeSecurityCenterHandler({
    environment: { SECURITY_CENTER_WRITER_DATABASE_URL: 'postgresql://a:b@c:5432/d', SECURITY_CENTER_DNS_RESOLVERS: '1.1.1.1' },
    fetchImpl: async (url) => (url.pathname === '/auth/v1/user'
      ? Response.json({ id })
      : Response.json({ salon_owner: true, salon_admin: false, platform_read: false, platform_write: false, platform_approve: false })),
  });
  const res = await request(handler, { body: { action: 'capabilities' } });
  assert.equal(res.code, 200);
  assert.equal(res.body.salon_owner, true);
  assert.equal(res.body.dns_checks, true);
  assert.deepEqual(res.body.pentagi, { enabled: false, autonomous: false });
});

test('a missing database RPC reports not_provisioned, not a generic outage', async () => {
  const handler = makeSecurityCenterHandler({
    fetchImpl: async (url) => (url.pathname === '/auth/v1/user'
      ? Response.json({ id })
      : new Response('{"message":"function not found"}', { status: 404 })),
  });
  const res = await request(handler, { body: { action: 'capabilities' } });
  assert.equal(res.code, 503);
  assert.equal(res.body.error, 'not_provisioned');
  assert.equal(res.body.retryable, false);
});

test('DNS actions without a writer and resolvers return dns_unconfigured', async () => {
  const handler = makeSecurityCenterHandler({
    environment: {},
    fetchImpl: async (url) => (url.pathname === '/auth/v1/user'
      ? Response.json({ id })
      : Response.json({ error: 'not_found' })),
  });
  const res = await request(handler, { body: { action: 'request', id, request_key: id } });
  assert.equal(res.code, 503);
  assert.equal(res.body.error, 'dns_unconfigured');
});


test('legacy JWT API keys must declare the anon role; service role never reaches Auth', async () => {
  const key = role => ['header', Buffer.from(JSON.stringify({ role })).toString('base64url'), 'signature'].join('.');
  assert.equal(resolveSecurityCenterConfiguration({ SUPABASE_ANON_KEY: key('anon') }).enabled, true);
  for (const value of [key('service_role'), key('authenticated'), 'header.invalid.signature', 'sb_secret_fixture']) {
    let calls = 0;
    const handler = makeSecurityCenterHandler({ environment: { SUPABASE_ANON_KEY: value }, fetchImpl: async () => { calls++; throw new Error('unexpected'); } });
    const res = await request(handler, { body: { action: 'capabilities' } });
    assert.equal(res.code, 404);
    assert.equal(calls, 0);
  }
});
