import assert from 'node:assert/strict';
import { build } from 'esbuild';

// Bundle only the pure route-policy module so these checks exercise the same
// function used by main.tsx without needing a browser or a running web server.
const result = await build({
  stdin: {
    contents: "export { requiresFullApplication } from './src/lib/publicRoutePolicy.ts';",
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  logLevel: 'silent',
});
const source = result.outputFiles[0]?.text;
assert.ok(source, 'public route policy bundles for the regression test');
const { requiresFullApplication } = await import(
  `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
);

function location(hostname, pathname, search = '', hash = '') {
  const origin = `https://${hostname}`;
  return { hostname, pathname, search, hash, origin, href: `${origin}${pathname}${search}${hash}` };
}

const marketingRoutes = [
  '/about',
  '/why-nexora',
  '/salon-os',
  '/pricing',
  '/privacy',
  '/salon-onboarding',
  '/salon-growth',
  '/growth-partner-rewards',
  '/partner-rewards',
];
const platformHosts = [
  '127.0.0.1',
  'localhost',
  'nexorasalon.online',
  'www.nexorasalon.online',
  'studioflow-pr-139.vercel.app',
];

for (const hostname of platformHosts) {
  for (const pathname of marketingRoutes) {
    assert.equal(
      requiresFullApplication(location(hostname, pathname)),
      false,
      `${hostname}${pathname} stays on its prerendered public marketing route`,
    );
    assert.equal(
      requiresFullApplication(location(hostname, `${pathname}/`)),
      false,
      `${hostname}${pathname}/ keeps trailing-slash normalization`,
    );
  }
}

// Query-driven app/storefront/auth flows must keep the full application even
// when their pathname is also a marketing route.
for (const [pathname, search] of [
  ['/', '?site=vijaysalojaipur'],
  ['/salon-os', '?site=vijaysalojaipur'],
  ['/pricing', '?app=1'],
  ['/pricing', '?create=1'],
  ['/salon-onboarding', '?auth=signup'],
  ['/', '?customer_ref=abc'],
]) {
  assert.equal(
    requiresFullApplication(location('127.0.0.1', pathname, search)),
    true,
    `${pathname}${search} retains its application/storefront bootstrap`,
  );
}

// The exact first-party builder voice entry must bootstrap the authenticated app
// immediately rather than wait for marketing hydration or a storage event.
for (const hostname of ['127.0.0.1', 'localhost', 'nexorasalon.online']) {
  assert.equal(requiresFullApplication(location(hostname, '/', '?khushiVoice=1')), true);
  assert.equal(requiresFullApplication(location(hostname, '/', '?khushiVoice=0')), false);
  assert.equal(requiresFullApplication(location(hostname, '/pricing', '?khushiVoice=1')), false);
}
assert.equal(requiresFullApplication(location('127.0.0.1', '/', '?khushiVoice=1&khushiVoice=1')), false);

// A custom salon domain/subdomain keeps ownership of its path: a registered
// salon slug may legitimately share a name with a marketing route.
assert.equal(
  requiresFullApplication(location('salon.custom-domain.example', '/pricing')),
  true,
  'a custom-domain storefront is not reclassified as the platform pricing page',
);

// Auth, staff and ordinary application paths retain their existing bootstrap.
for (const pathname of ['/login', '/sign-in/', '/sign-up', '/staff', '/staff/login', '/staff/accept', '/owner/security-center']) {
  assert.equal(
    requiresFullApplication(location('127.0.0.1', pathname)),
    true,
    `${pathname} still requires its application route`,
  );
}
assert.equal(requiresFullApplication(location('127.0.0.1', '/')), false, 'plain platform homepage stays public');

console.log('PASS: reserved NEXORA marketing routes hydrate on platform hosts while explicit app queries, custom-domain storefronts, auth and staff routes retain their application bootstrap.');
