// Runs the built production server against a fake Supabase (run `npm run build` first).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import test from 'node:test';

const SITE = '11111111-1111-4111-8111-111111111111';

test('new route limits and the signed upload endpoint', async (t) => {
  const port = await new Promise((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
  });
  const child = spawn(process.execPath, ['--import', './tests/fixtures-launch-supabase.mjs', 'scripts/start-production.mjs', '--port', String(port)], {
    env: {
      PATH: process.env.PATH, PORT: String(port), TRUST_PROXY: '1',
      SUPABASE_URL: 'https://fixture.studioflow.invalid',
      SUPABASE_PUBLISHABLE_KEY: 'fixture-publishable-key',
      SUPABASE_SERVICE_ROLE_KEY: 'fixture-service-key',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => child.kill('SIGKILL'));
  let output = '';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Server did not start: ${output}`)), 30000);
    const watch = (chunk) => { output += chunk; if (output.includes('running')) { clearTimeout(timer); resolve(); } };
    child.stdout.on('data', watch); child.stderr.on('data', watch);
    child.once('exit', (code) => reject(new Error(`Server exited ${code}: ${output}`)));
  });
  let ip = 0;
  const visitor = () => `198.51.100.${++ip}`;
  const call = (path, from, init = {}) => fetch(`http://127.0.0.1:${port}${path}`, {
    redirect: 'manual', ...init,
    headers: { 'x-forwarded-for': from, 'x-forwarded-proto': 'https', 'content-type': 'application/json', ...init.headers },
  });

  for (const [path, max, init] of [
    ['/api/health', 120],
    ['/sitemap.xml', 60],
    ['/api/storefront?site=demo-salon', 600],
    ['/api/nexora-demo-leads', 30, { method: 'POST', body: JSON.stringify({ action: 'list' }) }],
  ]) {
    await t.test(`${path} allows ${max} a minute per visitor`, async () => {
      const from = visitor();
      for (let i = 0; i < max; i++) assert.notEqual((await call(path, from, init)).status, 429, `request ${i + 1}`);
      const limited = await call(path, from, init);
      assert.equal(limited.status, 429);
      assert.ok(limited.headers.get('retry-after'));
      assert.notEqual((await call(path, visitor(), init)).status, 429, 'another visitor is unaffected');
    });
  }

  await t.test('signed upload validates input and is limited to 10 per 10 minutes', async () => {
    const upload = (from, body) => call('/api/ink-reference-upload', from, { method: 'POST', body: JSON.stringify(body) });
    const ok = await upload(visitor(), { siteId: SITE, contentType: 'image/png' });
    assert.equal(ok.status, 200);
    const data = await ok.json();
    assert.match(data.path, new RegExp(`^${SITE}/[0-9a-f-]{36}\\.png$`));
    assert.equal(data.token, 'fixture-token');
    assert.equal(ok.headers.get('cache-control'), 'no-store');
    for (const body of [{ siteId: 'nope', contentType: 'image/png' }, { siteId: SITE, contentType: 'image/svg+xml' }, { siteId: SITE, contentType: 'constructor' }, { siteId: SITE, contentType: 'toString' }, { siteId: SITE, contentType: ['image/png'] }, { siteId: `${SITE}/../x`, contentType: 'image/png' }, {}]) {
      assert.equal((await upload(visitor(), body)).status, 400, JSON.stringify(body));
    }
    const unknown = await upload(visitor(), { siteId: '22222222-2222-4222-8222-222222222222', contentType: 'image/png' });
    assert.equal(unknown.status, 404);
    const from = visitor();
    for (let i = 0; i < 10; i++) assert.equal((await upload(from, { siteId: SITE, contentType: 'image/jpeg' })).status, 200);
    assert.equal((await upload(from, { siteId: SITE, contentType: 'image/jpeg' })).status, 429);
  });
});
