import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';

const ENTRY = 'supabase/functions/studioflow-map-locations/index.ts';
const source = readFileSync(ENTRY, 'utf8');
assert.doesNotMatch(source, /studioflow_map_cache|\bdb\.from\s*\(/,
  'map lookup must use only its existing private-schema RPC contract');

const edgeEnv = {
  SUPABASE_URL: 'https://project.example.test',
  SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: 'sb_publishable_fixture' }),
  SUPABASE_SECRET_KEYS: JSON.stringify({ default: 'sb_secret_fixture' }),
};
const state = {
  rpcCalls: [],
  rateLimit: { allowed: true, retryAfterSeconds: 60 },
  claim: { status: 'lookup', query: 'Jaipur, India', accuracy: 'city', token: 'fixture-claim-token' },
  saved: true,
  rpcError: null,
  fromCalls: 0,
};
let handler;
globalThis.Deno = {
  env: { get: (name) => edgeEnv[name] },
  serve: (fn) => { handler = fn; },
};
globalThis.__mapTestClient = {
  rpc: async (name, args) => {
    state.rpcCalls.push({ name, args });
    if (state.rpcError) return { data: null, error: new Error('fixture database error') };
    if (name === 'studioflow_edge_rate_limit_claim') return { data: state.rateLimit, error: null };
    if (name === 'studioflow_map_claim') return { data: state.claim, error: null };
    if (name === 'studioflow_map_complete') return { data: state.saved, error: null };
    throw new Error('Unexpected RPC ' + name);
  },
  from: () => { state.fromCalls += 1; throw new Error('Direct table access is forbidden'); },
};
globalThis.__mapTestFetch = async () => Response.json([{ lat: '26.9124', lon: '75.7873', display_name: 'Jaipur, Rajasthan, India' }]);
const built = await build({
  entryPoints: [ENTRY],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  plugins: [{
    name: 'stub-supabase-client',
    setup(builder) {
      builder.onResolve({ filter: /^npm:@supabase\/supabase-js/ }, () => ({ path: 'supabase', namespace: 'map-test' }));
      builder.onLoad({ filter: /.*/, namespace: 'map-test' }, () => ({
        contents: 'export const createClient = () => globalThis.__mapTestClient;',
        loader: 'js',
      }));
    },
  }],
});
const originalFetch = globalThis.fetch;
// Keep the fetch stub installed while invoking the registered handler. The
// module import only registers Deno.serve; the provider request happens later,
// when each test calls the handler.
globalThis.fetch = (...args) => globalThis.__mapTestFetch(...args);
await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'));
assert.equal(typeof handler, 'function', 'Deno.serve registers the map handler');

const call = (body, { method = 'POST', headers = {}, rawBody } = {}) => handler(new Request(
  'https://edge.example.test/functions/v1/studioflow-map-locations',
  {
    method,
    headers: {
      apikey: 'sb_publishable_fixture',
      'content-type': 'application/json',
      ...headers,
    },
    body: method === 'GET' || method === 'OPTIONS' ? undefined : (rawBody ?? JSON.stringify(body)),
  },
));
const origin = 'https://nexorasalon.online';
const resetCalls = () => { state.rpcCalls = []; };
const lastRpc = (name) => state.rpcCalls.filter((entry) => entry.name === name).at(-1);

{
  const response = await call(null, { method: 'OPTIONS', headers: { origin } });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
  assert.equal(response.headers.get('Vary'), 'Origin');
}
{
  resetCalls();
  const response = await call({ kind: 'salon', key: 'jaipur-salon' }, { headers: { origin: 'https://attacker.example' } });
  assert.equal(response.status, 403);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(state.rpcCalls.length, 0, 'unapproved origins never reach the database');
}
{
  const response = await call(null, { method: 'GET', headers: { origin } });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('Allow'), 'POST, OPTIONS');
}
{
  const response = await call({ kind: 'salon', key: 'jaipur-salon' }, { headers: { origin, apikey: 'wrong-key' } });
  assert.equal(response.status, 401);
}
{
  const response = await call({ kind: 'unknown', key: 'jaipur-salon' }, { headers: { origin } });
  assert.equal(response.status, 400);
}
{
  const response = await call({}, { headers: { origin }, rawBody: '{not-json' });
  assert.equal(response.status, 400);
}
{
  const response = await call({}, { headers: { origin }, rawBody: 'x'.repeat(32769) });
  assert.equal(response.status, 413, 'actual request bytes are bounded even without Content-Length');
}
{
  resetCalls();
  state.rateLimit = { allowed: false, retryAfterSeconds: 34 };
  const response = await call({ kind: 'salon', key: 'jaipur-salon' }, {
    headers: { origin, 'x-forwarded-for': '203.0.113.19, 10.0.0.1' },
  });
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('Retry-After'), '34');
  const rate = lastRpc('studioflow_edge_rate_limit_claim');
  assert.equal(rate.args.p_window_seconds, 60);
  assert.equal(rate.args.p_max_attempts, 10);
  assert.match(rate.args.p_bucket_key, /^map-locations-ip:[a-f0-9]{64}$/);
  assert.ok(!rate.args.p_bucket_key.includes('203.0.113.19'), 'raw client IP is never stored in the bucket key');
  assert.equal(state.rpcCalls.some(x => x.name === 'studioflow_map_claim'), false);
}
{
  resetCalls();
  state.rateLimit = { allowed: true, retryAfterSeconds: 60 };
  state.rpcError = true;
  const response = await call({ kind: 'salon', key: 'jaipur-salon' }, {
    headers: { origin, 'x-forwarded-for': '203.0.113.21' },
  });
  assert.equal(response.status, 503, 'rate-limit backend failure is fail-closed');
  assert.equal(state.rpcCalls.some(x => x.name === 'studioflow_map_claim'), false);
  state.rpcError = null;
}
{
  resetCalls();
  state.claim = { status: 'lookup', query: 'Jaipur, India', accuracy: 'city', token: 'fixture-claim-token' };
  state.saved = true;
  globalThis.__mapTestFetch = async (url, init) => {
    const lookupUrl = new URL(String(url));
    assert.equal(lookupUrl.origin, 'https://nominatim.openstreetmap.org');
    assert.equal(lookupUrl.pathname, '/search');
    assert.equal(lookupUrl.searchParams.get('countrycodes'), 'in');
    assert.equal(lookupUrl.searchParams.get('q'), 'Jaipur, India');
    assert.equal(init.headers.Referer, 'https://nexorasalon.online/');
    return Response.json([{ lat: '26.9124', lon: '75.7873', display_name: 'Jaipur, Rajasthan, India' }]);
  };
  const response = await call({ kind: 'salon', key: 'jaipur-salon' }, {
    headers: { origin, 'x-forwarded-for': '203.0.113.20' },
  });
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.status, 'ready');
  assert.equal(payload.latitude, 26.9124);
  assert.equal(payload.longitude, 75.7873);
  assert.equal(payload.accuracy, 'city');
  assert.deepEqual(lastRpc('studioflow_map_claim').args, { p_kind: 'salon', p_key: 'jaipur-salon' });
  assert.deepEqual(lastRpc('studioflow_map_complete').args, {
    p_kind: 'salon',
    p_key: 'jaipur-salon',
    p_token: 'fixture-claim-token',
    p_lat: 26.9124,
    p_lon: 75.7873,
    p_display: 'Jaipur, Rajasthan, India',
  });
}
{
  resetCalls();
  state.claim = { status: 'lookup', query: 'Jodhpur, India', accuracy: 'city', token: 'empty-token' };
  state.saved = true;
  globalThis.__mapTestFetch = async () => Response.json([]);
  const response = await call({ kind: 'template', key: 'template-12' }, { headers: { origin } });
  assert.deepEqual(await response.json(), { status: 'unavailable' });
  assert.deepEqual(lastRpc('studioflow_map_claim').args, { p_kind: 'template', p_key: 'template-12' });
  assert.equal(lastRpc('studioflow_map_complete').args.p_lat, null);
  assert.equal(lastRpc('studioflow_map_complete').args.p_lon, null);
}
{
  resetCalls();
  state.claim = { status: 'ready', latitude: 26.9, longitude: 75.8, accuracy: 'verified' };
  globalThis.__mapTestFetch = async () => { throw new Error('ready cache must avoid provider'); };
  const response = await call({ kind: 'salon', key: 'ready-salon' }, { headers: { origin } });
  assert.deepEqual(await response.json(), state.claim);
  state.claim = { ...state.claim, token: 'sensitive-token', query: 'internal-query', additional: 'unexpected' };
  const safe = await call({ kind: 'salon', key: 'ready-salon' }, { headers: { origin } });
  assert.deepEqual(await safe.json(), {status:'ready',latitude:26.9,longitude:75.8,accuracy:'verified'});
}
{
  resetCalls();
  state.claim = { status: 'lookup', query: 'Ajmer, India', accuracy: 'city', token: 'provider-error-token' };
  globalThis.__mapTestFetch = async () => Response.json({ error: 'upstream detail must not leak' }, { status: 503 });
  const response = await call({ kind: 'salon', key: 'ajmer-salon' }, { headers: { origin } });
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /upstream detail/);
  assert.equal(state.rpcCalls.some(x => x.name === 'studioflow_map_complete'), false);
}
{
  resetCalls();
  state.claim = { status: 'busy', retryAfterMs: 1500 };
  state.rateLimit = { allowed: true, retryAfterSeconds: 60 };
  const response = await call({ kind: 'template', key: 'template-16' }, { headers: { origin } });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), state.claim);
  assert.equal(state.rpcCalls.some(x => x.name === 'studioflow_edge_rate_limit_claim'), false);
}

{
  resetCalls();
  state.claim = { status: 'lookup', query: 'Jaipur', accuracy: 'city', token: 'invalid-provider-token' };
  globalThis.__mapTestFetch = async () => Response.json({ unexpected: true });
  const response = await call({ kind: 'salon', key: 'jaipur-salon' }, { headers: { origin } });
  assert.equal(response.status, 503);
  assert.equal(state.rpcCalls.some(x => x.name === 'studioflow_map_complete'), false,
    'malformed upstream response must not poison the unavailable cache');
}
{
  resetCalls();
  state.claim = { status: 'lookup', query: 'Jaipur', accuracy: 'city', token: 'invalid-coordinate-token' };
  globalThis.__mapTestFetch = async () => Response.json([{lat:'',lon:null}]);
  const response = await call({ kind: 'salon', key: 'jaipur-salon' }, { headers: { origin } });
  assert.deepEqual(await response.json(), {status:'unavailable'});
  assert.equal(lastRpc('studioflow_map_complete').args.p_lat, null);
  assert.equal(lastRpc('studioflow_map_complete').args.p_lon, null);
}
assert.equal(state.fromCalls, 0, 'no direct public-table cache access occurs');
globalThis.fetch = originalFetch;
console.log('PASS: map runtime validates origin, key, method and body; hashes IP buckets; enforces rate limits; and uses the deployed private-schema map claim/complete RPCs.');
