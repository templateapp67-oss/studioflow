import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

/** Bundle the real Worker entry with its platform and app imports stubbed. */
async function loadWorker() {
  const stubs: Record<string, string> = {
    'cloudflare:node': `export const httpServerHandler = () => ({ fetch: async (request) => globalThis.__upstream(request) });`,
    'cloudflare:workers': `export const env = {};`,
    '../dist/storefront-renderer.cjs': `export default {};`,
    '../api/storefront': `export const configureStorefrontRenderer = () => {}; export const configureWorkerPublicStorefrontLookup = () => {};`,
    '../server': `export const startServer = async () => ({ app: {}, server: {} });`,
  };
  const out = await build({
    entryPoints: ['worker/index.ts'], bundle: true, format: 'esm', platform: 'node', write: false,
    plugins: [{
      name: 'stubs',
      setup(b) {
        b.onResolve({ filter: /.*/ }, (args) => args.path in stubs ? { path: args.path, namespace: 'stub' } : undefined);
        b.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({ contents: stubs[args.path], loader: 'js' }));
      },
    }],
  });
  return (await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`)).default;
}

test('public storefront pages are edge cached, everything else is not', async () => {
  const worker = await loadWorker();
  const globals = globalThis as any;
  const originalCaches = globals.caches;
  const store = new Map<string, Response>();
  const puts: Promise<unknown>[] = [];
  let calls = 0;
  let seenIp: string | null = null;
  let seenHost: string | null = null;
  let cacheReadFailure = false;
  let cacheWriteFailure = false;
  let reply = () => new Response('page', { headers: { 'cache-control': 'public, max-age=0, s-maxage=30' } });
  globals.__upstream = async (request: Request) => { calls++; seenIp = request.headers.get('x-forwarded-for'); seenHost = request.headers.get('x-forwarded-host'); return reply(); };
  globals.caches = { default: {
    match: async (request: Request) => { if (cacheReadFailure) throw new Error('cache read failed'); return store.get(request.url)?.clone(); },
    put: async (request: Request, response: Response) => { if (cacheWriteFailure) throw new Error('cache write failed'); store.set(request.url, response); },
  } };
  const ctx = { waitUntil: (promise: Promise<unknown>) => { puts.push(promise); } };
  const get = async (path: string, init: RequestInit = {}) => {
    const response = await worker.fetch(new Request(`https://nexorasalon.online${path}`, {
      ...init, headers: { 'cf-connecting-ip': '203.0.113.9', 'x-forwarded-for': '6.6.6.6', 'x-forwarded-host': 'evil.invalid', ...init.headers },
    }), {}, ctx);
    await Promise.all(puts);
    return response;
  };
  try {
    assert.equal(await (await get('/?site=a')).text(), 'page');
    assert.equal(seenIp, '203.0.113.9', 'spoofed forwarded address is replaced');
    assert.equal(seenHost, null, 'spoofed forwarded host is dropped');
    assert.equal(await (await get('/?site=a')).text(), 'page');
    assert.equal(calls, 1, 'second view is served from cache');
    assert.equal(puts.length, 1, 'write is handed to waitUntil');

    for (const headers of [{ authorization: 'Bearer fake' }, { cookie: 'session=fake' }, { range: 'bytes=0-10' }]) {
      const before = calls;
      await get('/?site=a', { headers });
      assert.equal(calls, before + 1, 'personalized or partial request bypasses shared cache');
    }
    await get('/?site=missing-ip', { headers: { 'cf-connecting-ip': '' } });
    assert.equal(seenIp, null, 'untrusted forwarding is discarded if verified IP is missing');
    await get('/?site=bad-ip', { headers: { 'cf-connecting-ip': 'bad-ip' } });
    assert.equal(seenIp, null, 'invalid verified IP does not become a trust-proxy address');
    cacheReadFailure = true; cacheWriteFailure = true;
    assert.equal(await (await get('/?site=cache-error')).text(), 'page');
    cacheReadFailure = false; cacheWriteFailure = false;


    for (const path of ['/?site=a&preview=1', '/', '/api/health?site=a']) {
      const before = calls; await get(path); await get(path);
      assert.equal(calls, before + 2, `${path} is never cached`);
    }
    const before = calls;
    await get('/?site=post', { method: 'POST' }); await get('/?site=post', { method: 'POST' });
    assert.equal(calls, before + 2, 'POST is never cached');

    for (const [site, make] of [
      ['private', () => new Response('x', { headers: { 'cache-control': 'no-store' } })],
      ['missing', () => new Response('x', { status: 404, headers: { 'cache-control': 's-maxage=30' } })],
      ['cookie', () => new Response('x', { headers: { 'cache-control': 'public, s-maxage=30', 'set-cookie': 'a=1' } })],
      ['private-age', () => new Response('x', { headers: { 'cache-control': 'public, private, s-maxage=30' } })],
      ['zero-age', () => new Response('x', { headers: { 'cache-control': 'public, s-maxage=0' } })],
      ['vary', () => new Response('x', { headers: { 'cache-control': 'public, s-maxage=30', vary: 'Cookie' } })],
    ] as const) {
      reply = make;
      await get(`/?site=${site}`);
      assert.equal(store.has(`https://nexorasalon.online/?site=${site}`), false, `${site} response is not stored`);
    }
  } finally {
    globals.caches = originalCaches;
    delete globals.__upstream;
  }
});
