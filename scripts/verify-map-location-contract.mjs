import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

const source = await readFile(new URL('../supabase/functions/studioflow-map-locations/index.ts', import.meta.url), 'utf8');
const publicKey = source.match(/const publicKey='([^']+)'/)[1];
let handler, calls, upstream, claim, saved, allowRate;
function reset() {
  calls = []; upstream = []; allowRate = true; saved = true;
  claim = { status: 'lookup', query: 'Approved salon, Jaipur', token: 'claim-token', accuracy: 'address' };
}
reset();
const env = { MAP_LOCATION_RATE_LIMIT_SALT: 'test-salt', SUPABASE_URL: 'https://example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test-server-key' };
const ctx = {
  Deno: { env: { get: key => env[key] }, serve: fn => { handler = fn; } },
  createClient: () => ({ rpc: async (name, args) => {
    calls.push([name, args]);
    if (name === 'studioflow_edge_rate_limit_claim') return {data: { allowed: allowRate, retryAfterSeconds: 60 }};
    if (name === 'studioflow_map_claim') return {data: claim};
    if (name === 'studioflow_map_complete') return {data: saved};
    throw new Error('Unexpected RPC');
  } }),
  isAllowedBrowserOrigin: origin => origin === null || origin === 'https://nexorasalon.online',
  browserCorsHeaders: () => ({}),
  crypto, Response, Request, URL, URLSearchParams, AbortSignal, TextEncoder, TextDecoder,
  fetch: async (url, options) => {
    upstream.push([String(url), options]);
    return Response.json([{lat:'26.9',lon:'75.8',display_name:'Jaipur'}]);
  },
};
vm.runInNewContext(stripTypeScriptTypes(source.replace(/^import .*;$/gm, ''), {mode:'strip'}), ctx);
const request = (body, overrides = {}) => handler(new Request('https://example.invalid/map', {
  method: 'POST', headers: { apikey: publicKey, 'x-forwarded-for': '192.0.2.1', origin: 'https://nexorasalon.online' }, body: JSON.stringify(body), ...overrides
}));
const valid = {kind:'salon',key:'star-salon',address:'UNTRUSTED ADDRESS'};
let response = await request(valid);
assert.equal(response.status, 200);
assert.equal((await response.json()).status, 'ready');
assert.equal(calls[0][0], 'studioflow_edge_rate_limit_claim');
assert.equal(calls[0][1].p_max_attempts,10);
assert.equal(calls[0][1].p_window_seconds,60);
assert.match(calls[0][1].p_bucket_key,/^map-locations-ip:[a-f0-9]{64}$/);
assert.equal(calls[1][0], 'studioflow_map_claim');
assert.equal(JSON.stringify(calls[1][1]), JSON.stringify({p_kind:'salon',p_key:'star-salon'}));
assert.equal(calls[2][0], 'studioflow_map_complete');
assert.equal(calls[2][1].p_token, 'claim-token');
assert.equal(new URL(upstream[0][0]).searchParams.get('q'), claim.query);
assert.equal(new URL(upstream[0][0]).searchParams.get('countrycodes'), 'in');
assert.equal(upstream[0][1].redirect, 'error');
reset();
claim = {status:'ready',latitude:26.9,longitude:75.8,displayName:'Jaipur',accuracy:'address',token:'must-not-leak'};
response = await request(valid);
assert.equal((await response.json()).token, undefined);
assert.equal(upstream.length, 0);
reset();
allowRate = false;
assert.equal((await request(valid)).status, 429);
assert.equal(calls.length,1);
assert.equal(upstream.length,0);
reset();
assert.equal((await request({address:'arbitrary address'})).status, 400);
assert.equal((await request(valid,{method:'GET',body:undefined})).status,405);
assert.equal((await request(valid,{headers:{origin:'https://untrusted.invalid',apikey:publicKey}})).status,403);
assert.equal((await request(valid,{headers:{apikey:'invalid'}})).status,401);
assert.equal((await request({kind:'salon',key:'a'.repeat(33000)})).status,413);
assert.equal(calls.length,0);
assert.ok(!source.includes('studioflow_map_cache'));
console.log('PASS: approved map RPC contract, rate limit, origin, method, bounded body and server-derived geocoder query');
