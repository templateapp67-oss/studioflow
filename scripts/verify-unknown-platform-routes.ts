// Unknown platform URLs must never degrade into a salon-shaped 503.
//
// /terms and /contact have no published NEXORA page. They used to be treated
// as salon slugs, so the published-site lookup decided their fate: database
// unreachable -> "503 Salon temporarily unavailable", database reachable ->
// a salon "not published" 404. Both are wrong for platform paths. They now
// resolve to no slug and the handler answers a clean 404 with no database
// access, which this suite proves against the real handler with a mocked
// request/response pair. A genuinely unknown salon slug in local-audit mode
// (the offline stand-in for an empty lookup) must also be a clean 404.
import assert from 'node:assert/strict';
import storefrontHandler, {
  configureWorkerPublicStorefrontLookup,
  isPlatformNotFoundPath,
  resolveStorefrontSlug,
} from '../api/storefront';

// Offline stand-in: STUDIOFLOW_LOCAL_AUDIT=1 makes the handler treat every
// slug as unpublished instead of touching the live Supabase project.
process.env.STUDIOFLOW_LOCAL_AUDIT = '1';

type MockResponse = {
  statusCode: number;
  headers: Map<string, string>;
  body: string;
  status(code: number): MockResponse;
  setHeader(name: string, value: string): void;
  send(body: string): void;
  end(): void;
};

function mockResponse(): MockResponse {
  const res: MockResponse = {
    statusCode: 200,
    headers: new Map(),
    body: '',
    status(code: number) { this.statusCode = code; return this; },
    setHeader(name: string, value: string) { this.headers.set(name.toLowerCase(), value); },
    send(body: string) { this.body = body; },
    end() { /* HEAD: no body */ },
  };
  return res;
}

async function request(path: string, method = 'GET'): Promise<MockResponse> {
  const res = mockResponse();
  await storefrontHandler(
    { method, url: path, headers: { host: 'localhost:3000' } },
    res as never,
  );
  return res;
}

const platform = (path: string) => new URL(`http://localhost${path}`);

// Slug resolution: platform words are not salons.
assert.equal(resolveStorefrontSlug(platform('/terms'), 'localhost'), null, '/terms must not resolve to a salon slug');
assert.equal(resolveStorefrontSlug(platform('/contact'), 'localhost'), null, '/contact must not resolve to a salon slug');
assert.equal(resolveStorefrontSlug(platform('/why-nexora'), 'localhost'), null, '/why-nexora is a prerendered platform page, not a salon');
assert.equal(resolveStorefrontSlug(platform('/owner'), 'localhost'), null, '/owner is an app route, not a salon');
assert.equal(resolveStorefrontSlug(platform('/some-real-salon'), 'localhost'), 'some-real-salon', 'salon slugs still resolve');

// Clean-404 classification.
assert.equal(isPlatformNotFoundPath(platform('/terms')), true);
assert.equal(isPlatformNotFoundPath(platform('/terms/')), true);
assert.equal(isPlatformNotFoundPath(platform('/contact')), true);
assert.equal(isPlatformNotFoundPath(platform('/about')), false, 'published platform pages are not 404s');
assert.equal(isPlatformNotFoundPath(platform('/some-real-salon')), false);

// Handler behaviour with no live database involved.
for (const path of ['/terms', '/contact']) {
  const res = await request(path);
  assert.equal(res.statusCode, 404, `${path} must be a clean 404, got ${res.statusCode}`);
  assert.equal(res.headers.get('x-nexora-ssr-stage'), 'platform-not-found', `${path} must not reach the salon lookup`);
  assert.match(res.body, /Page not found/, `${path} explains itself`);
  assert.doesNotMatch(res.body, /temporarily unavailable/i, `${path} must never degrade into a salon 503`);
  assert.equal(res.headers.get('x-robots-tag'), 'noindex');
}

const head = await request('/terms', 'HEAD');
assert.equal(head.statusCode, 404, 'HEAD /terms is also a clean 404');
assert.equal(head.body, '', 'HEAD carries no body');

const post = await request('/terms', 'POST');
assert.equal(post.statusCode, 405, 'non-GET/HEAD still rejected before routing');

// A genuinely unknown salon slug: with the offline stand-in the lookup finds
// nothing, which must stay a clean salon 404 (never a 503).
const unknownSalon = await request('/definitely-not-a-published-salon');
assert.equal(unknownSalon.statusCode, 404, 'unknown salon slug must be a clean 404 when the lookup finds nothing');
assert.match(unknownSalon.body, /not published/, 'unknown salon keeps the salon-specific 404 copy');
assert.doesNotMatch(unknownSalon.body, /temporarily unavailable/i);

// Cloudflare Worker path: the Worker configures a request-local REST lookup
// (configureWorkerPublicStorefrontLookup) instead of the Supabase client.
// The same contract must hold there, and platform paths must not call the
// fetcher at all. Runs last because the lookup configuration is module-global.
let workerFetchCalls = 0;
let workerFetchResponder: () => Response = () => new Response('[]', { status: 200 });
configureWorkerPublicStorefrontLookup((async () => {
  workerFetchCalls += 1;
  return workerFetchResponder();
}) as typeof fetch, false);

for (const path of ['/terms', '/contact']) {
  const res = await request(path);
  assert.equal(res.statusCode, 404, `Worker: ${path} must be a clean 404`);
  assert.equal(res.headers.get('x-nexora-ssr-stage'), 'platform-not-found', `Worker: ${path} stage`);
}
assert.equal(workerFetchCalls, 0, 'Worker: /terms and /contact must never reach the salon lookup fetcher');

const workerUnknown = await request('/definitely-not-a-published-salon');
assert.equal(workerFetchCalls, 1, 'Worker: unknown salon slug goes through the lookup exactly once');
assert.equal(workerUnknown.statusCode, 404, 'Worker: empty lookup result is a clean 404');
assert.equal(workerUnknown.headers.get('x-robots-tag'), 'noindex');
assert.doesNotMatch(workerUnknown.body, /temporarily unavailable/i);

// Lookup failure: 503 with the generic body only — upstream detail must not leak.
workerFetchResponder = () => new Response('UPSTREAM-DETAIL-THAT-MUST-NOT-LEAK', { status: 500 });
const workerOutage = await request('/definitely-not-a-published-salon');
assert.equal(workerOutage.statusCode, 503, 'Worker: lookup failure is a 503');
assert.doesNotMatch(workerOutage.body, /UPSTREAM-DETAIL/, 'Worker: upstream error detail must never leak to visitors');
assert.doesNotMatch(workerOutage.body, /\bsupabase\b/i, 'Worker: body names no internal service');

console.log('PASS: /terms and /contact are clean platform 404s with no salon lookup (no 503 degradation), platform routes never resolve as salon slugs, and an unknown salon slug is a clean 404 against the offline stand-in.');
