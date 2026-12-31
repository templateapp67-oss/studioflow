import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createClient } = require('@supabase/supabase-js');

// Keep the offline harness from leaving a BroadcastChannel event loop open.
globalThis.BroadcastChannel = undefined;

const user = {
  id: '11111111-1111-4111-8111-111111111111',
  aud: 'authenticated', role: 'authenticated', email: 'fixture@example.invalid',
  created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
};

function memoryStorage(seed = {}) {
  const values = new Map(Object.entries(seed));
  return {
    values,
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
  };
}

function browser(url) {
  let current = new URL(url);
  const location = {
    get href() { return current.href; },
    get hash() { return current.hash; },
    set hash(value) { current.hash = value; },
    get search() { return current.search; },
    get pathname() { return current.pathname; },
    get origin() { return current.origin; },
  };
  const history = {
    state: null,
    replaceState(state, _title, next) {
      this.state = state;
      if (next) current = new URL(next, current);
    },
  };
  globalThis.window = {
    location, history,
    addEventListener() {}, removeEventListener() {},
    setTimeout, clearTimeout,
  };
  globalThis.document = {
    visibilityState: 'visible', addEventListener() {}, removeEventListener() {},
  };
  globalThis.localStorage = memoryStorage();
  globalThis.sessionStorage = memoryStorage();
  return { location, history, get url() { return current; } };
}

async function exercise({ url, flowType, storage, expectedEndpoint }) {
  const page = browser(url);
  const calls = [];
  globalThis.fetch = async (input, init) => {
    const target = new URL(input);
    calls.push([target.pathname + target.search, init?.method || 'GET']);
    if (expectedEndpoint === 'user' && target.pathname.endsWith('/auth/v1/user')) {
      return Response.json(user);
    }
    if (expectedEndpoint === 'pkce' && target.pathname.endsWith('/auth/v1/token')) {
      assert.equal(target.searchParams.get('grant_type'), 'pkce');
      const body = JSON.parse(init.body);
      assert.equal(body.auth_code, 'pkce-code');
      assert.equal(body.code_verifier, 'fixture-verifier');
      return Response.json({
        access_token: 'pkce-access', refresh_token: 'pkce-refresh', expires_in: 3600,
        token_type: 'bearer', user,
      });
    }
    throw new Error(`Unexpected fixture request: ${target.href}`);
  };
  const client = createClient('https://fixture.supabase.co', 'fixture-publishable-key', {
    auth: {
      flowType, persistSession: true, autoRefreshToken: false,
      detectSessionInUrl: true, storage, storageKey: 'fixture-auth',
      skipAutoInitialize: true,
    },
  });
  const result = await client.auth.initialize();
  assert.equal(result.error, null, result.error?.message);
  const sessionResult = await client.auth.getSession();
  const session = sessionResult.data.session;
  assert.equal(session?.user.id, user.id);
  assert.equal(calls.length, 1);
  return { page, client, calls };
}

const implicit = await exercise({
  url: 'https://app.invalid/login#access_token=implicit-access&refresh_token=implicit-refresh&expires_in=3600&token_type=bearer&type=signup',
  flowType: 'implicit', storage: memoryStorage(), expectedEndpoint: 'user',
});
assert.equal(implicit.page.url.hash, '', 'implicit SDK cleanup removes the bearer fragment');
assert.match(implicit.calls[0][0], /\/auth\/v1\/user$/);

const flowId = 'flow12345';
const pkceStorage = memoryStorage({
  'fixture-auth-code-verifier': JSON.stringify('fixture-verifier'),
});
const pkce = await exercise({
  url: 'https://app.invalid/admin/login?code=pkce-code',
  flowType: 'pkce', storage: pkceStorage, expectedEndpoint: 'pkce',
});
assert.equal(pkce.page.url.searchParams.get('code'), null, 'PKCE SDK cleanup removes the code');
assert.equal(pkce.page.url.searchParams.get('sb_flow_id'), null);
assert.match(pkce.calls[0][0], /\/auth\/v1\/token\?grant_type=pkce$/);

// Guard the locked SDK's flow mismatch explicitly: switching the root client
// to PKCE would reject the existing implicit Google callback before /user.
browser('https://app.invalid/login#access_token=implicit-access&refresh_token=implicit-refresh&expires_in=3600&token_type=bearer');
const mismatchClient = createClient('https://fixture.supabase.co', 'fixture-publishable-key', {
  auth: {
    flowType: 'pkce', persistSession: false, autoRefreshToken: false,
    detectSessionInUrl: true, storage: memoryStorage(), storageKey: 'fixture-auth',
    skipAutoInitialize: true,
  },
});
const mismatch = await mismatchClient.auth.initialize();
assert.equal(mismatch.error?.name, 'AuthPKCEGrantCodeExchangeError');

console.log('PASS: installed Auth JS implicit and PKCE callback contracts, cleanup, verifier exchange, and flow-mismatch guard.');
