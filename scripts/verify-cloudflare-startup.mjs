import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tsImport } from 'tsx/esm/api';

const { default: storefrontHandler, configureStorefrontRenderer, configureWorkerPublicStorefrontLookup } =
  await tsImport('../api/storefront.ts', import.meta.url);

const entry = readFileSync(new URL('../worker/index.ts', import.meta.url), 'utf8');
assert.match(entry, /^import storefrontRenderer from '\.\.\/dist\/storefront-renderer\.cjs';/m);
assert.match(entry, /configureStorefrontRenderer\(/);
assert.doesNotMatch(entry, /configureStorefrontRendererLoader/);
assert.match(entry, /configureWorkerPublicStorefrontLookup\(fetch, localAudit\)/);
assert.match(entry, /localAudit && url\.hostname !== '127\.0\.0\.1' && url\.hostname !== 'localhost'/);
assert.match(entry, /X-NEXORA-Worker-Audit/);
const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
assert.equal(config.minify, true);

const shell = '<!doctype html><html><body>NEXORA test shell</body></html>';
const profile = { businessName: 'Fixture Salon', businessType: 'hair_salon', city: 'Jaipur' };
const site = { profile, services: [], branding: {} };
configureStorefrontRenderer({
  getStorefrontShellHtml: () => shell,
  getStorefrontAssetTags: () => '<script type="module" src="/assets/fixture.js"></script>',
  renderPublishedSalonHtml: (content) => ({
    html: '<h1>' + (content?.profile?.businessName || profile.businessName) + '</h1>',
    preloadTags: [], profile: content?.profile || profile, normalizedContent: {}, site,
  }),
});

let calls = 0;
let releaseAbandoned;
configureWorkerPublicStorefrontLookup(async (url, options) => {
  calls += 1;
  assert.equal(url.hostname, 'zilwgiuiygqqardzutxi.supabase.co');
  assert.equal(url.pathname, '/rest/v1/public_salon_websites');
  assert.equal(url.searchParams.get('select'), 'slug,content,published_at');
  assert.equal(url.searchParams.get('limit'), '2');
  assert.equal(options.redirect, 'manual');
  assert.match(new Headers(options.headers).get('apikey'), /^sb_publishable_/);
  assert.equal(new Headers(options.headers).has('authorization'), false);
  const slug = url.searchParams.get('slug').slice(3);
  if (slug === 'abandoned') return new Promise(resolve => { releaseAbandoned = resolve; });
  if (slug === 'outage') return new Response(null, { status: 503 });
  if (slug === 'redirect') return new Response(null, { status: 302, headers: { location: 'https://example.com/' } });
  if (slug === 'missing') return Response.json([]);
  const row = { slug, content: site, published_at: '2026-01-01' };
  return Response.json(slug === 'duplicate' ? [row, row] : [row]);
});

async function request(url = '/?app=1', method = 'GET') {
  const response = {
    code: 0, headers: {}, body: '',
    status(code) { this.code = code; return this; },
    setHeader(name, value) { this.headers[name] = value; },
    send(body) { this.body = body; },
    end() {},
  };
  await storefrontHandler({ method, url, headers: { host: 'nexorasalon.online' } }, response);
  return response;
}
assert.equal((await request('/?site=fixture', 'POST')).code, 405);
assert.equal(calls, 0);
assert.equal((await request()).body, shell);
assert.equal((await request('/?app=1', 'HEAD')).body, '');
assert.equal(calls, 0, 'app shell does not need database');
const abandoned = request('/?site=abandoned');
assert.equal(typeof releaseAbandoned, 'function');
const good = await request('/?site=fixture');
assert.equal(good.code, 200);
assert.match(good.body, /<h1>Fixture Salon<\/h1>/);
assert.match(good.body, /nexora-published-site-data/);
assert.match(good.body, /studioflow-seo-jsonld/);
assert.equal((await request('/?site=fixture', 'HEAD')).code, 200);
const missing = await request('/?site=missing');
assert.equal(missing.code, 404);
assert.equal(missing.headers['X-Robots-Tag'], 'noindex');
for (const slug of ['outage', 'redirect', 'duplicate']) {
  const failed = await request('/?site=' + slug);
  assert.equal(failed.code, 503, slug + ' Supabase lookup failure is surfaced as application HTTP 503');
  assert.equal(failed.headers['X-NEXORA-SSR-Stage'], 'public-database-error',
    slug + ' must identify the failure as an application-level public database lookup');
  assert.equal(failed.headers['X-Robots-Tag'], 'noindex',
    slug + ' failure responses must not be indexed');
  assert.equal(failed.headers['Cache-Control'], 'no-store',
    slug + ' transient failures must not be cached');
  assert.match(failed.body, /Salon temporarily unavailable/,
    slug + ' must return the generic outage page without exposing backend details');
}
const failedHead = await request('/?site=outage', 'HEAD');
assert.equal(failedHead.code, 503, 'HEAD reports the same application-level lookup failure status');
assert.equal(failedHead.body, '', 'HEAD does not return the HTML response body');
assert.equal(failedHead.headers['X-NEXORA-SSR-Stage'], 'public-database-error');
assert.equal((await request('/?site=fixture')).code, 200, 'failed request does not poison later requests');
releaseAbandoned(Response.json([]));
assert.equal((await abandoned).code, 404);
// Explicit Worker fixture binding works even without the bridged Node env
// or loopback Host header, while the entry itself rejects non-loopback URLs.
const beforeAudit = calls;
configureWorkerPublicStorefrontLookup(async () => {
  calls += 1;
  throw new Error('Offline Worker audit must never call the production endpoint.');
}, true);
const audit = await request('/?site=nexora-ssr-preview-published-fixture');
assert.equal(audit.code, 200);
assert.equal(audit.headers['X-NEXORA-SSR-Lookup'], 'local-fixture');
assert.match(audit.body, /NEXORA Offline SSR Fixture Salon/);
assert.equal((await request('/?site=nexora-ssr-preview-published-fixture', 'HEAD')).code, 200);
assert.equal((await request('/?site=nexora-ssr-missing-fixture')).code, 404);
assert.equal(calls, beforeAudit);
console.log('PASS: Cloudflare synchronous renderer, request-local public lookup, SEO, retry isolation and offline Worker fixture.');
