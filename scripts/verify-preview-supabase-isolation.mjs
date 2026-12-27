import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const ci = read('.github/workflows/ci.yml');
const preview = read('.github/workflows/cloudflare-preview.yml');
const bun = read('.github/workflows/cloudflare-bun.yml');
const guard = read('scripts/offline-browser.cjs');

for (const [name, workflow] of [['CI', ci], ['Cloudflare Preview CI', preview], ['Cloudflare Bun Verification', bun]]) {
  assert.doesNotMatch(workflow, /\$\{\{\s*vars\.VITE_SUPABASE_(?:URL|ANON_KEY|PUBLISHABLE_KEY)\s*\}\}/,
    name + ' must not bake repository Supabase variables into a preview bundle');
  assert.match(workflow, /https:\/\/studioflow-preview\.invalid/,
    name + ' must build with the non-routable preview Supabase URL');
  assert.match(workflow, /studioflow-offline-preview-fixture-key/,
    name + ' must use the non-production preview publishable-key fixture');
}
assert.match(preview, /SUPABASE_URL: https:\/\/studioflow-preview\.invalid/,
  'the local SSR preview must use the isolated server-side Supabase URL');
assert.match(preview, /--var "SUPABASE_URL:https:\/\/studioflow-preview\.invalid"/,
  'the local Worker smoke must use the isolated server-side Supabase URL');
assert.match(preview, /NODE_OPTIONS: --require=.*offline-browser\.cjs/,
  'local browser audits preload the outbound-network guard');
assert.match(ci, /export NODE_OPTIONS="--require=\$PWD\/scripts\/offline-browser\.cjs"/,
  'CI browser and SSR audits preload the outbound-network guard');

assert.match(guard, /const local = new Set\(\['127\.0\.0\.1', '::1', '\[::1\]', 'localhost'\]\)/);
assert.match(guard, /net\.Socket\.prototype\.connect = function/);
assert.match(guard, /Offline preview: external TCP denied/);
assert.match(guard, /local\.has\(host\)/);
assert.match(guard, /serviceWorkers: 'block'/);
assert.match(guard, /route\.abort\(\)/);

// Prove the preload blocks the actual production project before transport.
// No production data or credentials are read or sent by this test.
const preload = resolve(root, 'scripts/offline-browser.cjs');
const blocked = spawnSync(process.execPath, ['--input-type=module', '-e', `
  try {
    await fetch('https://zilwgiuiygqqardzutxi.supabase.co/rest/v1/', {signal: AbortSignal.timeout(3000)});
    console.error('Unexpected production Supabase network access');
    process.exitCode = 2;
  } catch (error) {
    const code = error?.cause?.code || error?.code || '';
    if (code !== 'ENETUNREACH') {
      console.error('Unexpected block result: ' + code + ' ' + error.message);
      process.exitCode = 1;
    } else {
      console.log('PREVIEW_EXTERNAL_BLOCKED ' + code);
    }
  }
`], {
  cwd: root,
  encoding: 'utf8',
  timeout: 8000,
  env: { ...process.env, NODE_OPTIONS: '--require=' + preload },
});
assert.equal(blocked.status, 0,
  'production Supabase must be blocked before transport: ' + (blocked.stderr || blocked.stdout));
assert.match(blocked.stdout, /PREVIEW_EXTERNAL_BLOCKED ENETUNREACH/);

// The same guard must preserve the local loopback preview used by SSR and E2E.
const loopback = spawnSync(process.execPath, ['--input-type=module', '-e', `
  import { createServer } from 'node:http';
  const server = createServer((_req, res) => { res.writeHead(200); res.end('loopback-ok'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = server.address().port;
    const response = await fetch('http://127.0.0.1:' + port + '/health');
    const body = await response.text();
    if (response.status !== 200 || body !== 'loopback-ok') process.exitCode = 1;
    else console.log('PREVIEW_LOOPBACK_ALLOWED');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
`], {
  cwd: root,
  encoding: 'utf8',
  timeout: 8000,
  env: { ...process.env, NODE_OPTIONS: '--require=' + preload },
});
assert.equal(loopback.status, 0,
  'loopback preview traffic must remain available: ' + (loopback.stderr || loopback.stdout));
assert.match(loopback.stdout, /PREVIEW_LOOPBACK_ALLOWED/);

console.log('PASS: build inputs use non-routable Supabase fixtures; production Supabase egress is blocked; loopback SSR remains reachable.');
