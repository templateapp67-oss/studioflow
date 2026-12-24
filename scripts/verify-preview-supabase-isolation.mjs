import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const ci = readFileSync(resolve(root, '.github/workflows/ci.yml'), 'utf8');
const render = readFileSync(resolve(root, '.github/workflows/render-preview.yml'), 'utf8');
const guard = readFileSync(resolve(root, 'scripts/offline-browser.cjs'), 'utf8');
const supabaseClient = readFileSync(resolve(root, 'src/lib/supabase.ts'), 'utf8');
const runner = readFileSync(resolve(root, 'scripts/run-all-verifications.mjs'), 'utf8');

for (const [name, workflow] of [['CI', ci], ['Render Preview', render]]) {
  assert.doesNotMatch(workflow, /\$\{\{\s*vars\.VITE_SUPABASE_(?:URL|ANON_KEY|PUBLISHABLE_KEY)\s*\}\}/,
    name + ' must not inject production Supabase build variables');
  assert.match(workflow, /https:\/\/studioflow-preview\.invalid/,
    name + ' must use the non-routable preview fixture URL');
  assert.match(workflow, /studioflow-offline-preview-fixture-key/,
    name + ' must use a non-production fixture key');
  assert.match(workflow, /STUDIOFLOW_PREVIEW_ISOLATION: '1'/,
    name + ' must enable the preview network tripwire');
}
assert.match(render, /--var "SUPABASE_URL:https:\/\/studioflow-preview\.invalid"/);
assert.doesNotMatch(render, /NODE_OPTIONS: --require=\.\//,
  'preview subprocess preload must not be relative to a child working directory');
assert.match(render, /NODE_OPTIONS: --require=\$\{\{ github\.workspace \}\}\/scripts\/offline-browser\.cjs/,
  'preview subprocesses must use an absolute workspace path for the network guard');

assert.match(guard, /PRODUCTION_SUPABASE_HOST = 'zilwgiuiygqqardzutxi\.supabase\.co'/);
assert.match(guard, /guardedPreviewFetch/);
assert.match(guard, /playwright-route/);
assert.ok(guard.includes("if (previewIsolation) {\\n  const connect = net.Socket.prototype.connect;"),
  'Node TCP interception must be installed only in strict preview processes');
assert.ok(guard.includes("if (host && !local.has(normalizedHost))"),
  'strict preview processes must deny outbound TCP while allowing normalized loopback hosts');
assert.ok(guard.includes("if (previewIsolation) {\\n  const connect = net.Socket.prototype.connect;"),
  'Node TCP interception must not be installed in non-preview verifier processes');
assert.match(guard, /process\.exit\(1\)/);

assert.match(supabaseClient, /STUDIOFLOW_NODE_TEST_FIXTURE/);
assert.match(supabaseClient, /STUDIOFLOW_PREVIEW_ISOLATION/);
assert.match(supabaseClient, /https:\/\/studioflow-preview\.invalid/);
assert.match(runner, /STUDIOFLOW_NODE_TEST_FIXTURE = '1'/);
assert.match(runner, /HOSTED_BROWSER_AUDITS\.has\(suite\)/);

const preload = resolve(root, 'scripts/offline-browser.cjs');
const child = spawnSync(process.execPath, [
  '--eval',
  `void fetch('https://zilwgiuiygqqardzutxi.supabase.co/rest/v1/').catch(() => {}); setTimeout(() => process.exit(0), 300);`,
], {
  cwd: root,
  encoding: 'utf8',
  timeout: 10_000,
  env: {
    ...process.env,
    STUDIOFLOW_PREVIEW_ISOLATION: '1',
    NODE_OPTIONS: `--require=${preload}`,
  },
});
assert.equal(child.status, 1, 'production Supabase access must terminate the preview test process immediately');
assert.match((child.stderr || '') + (child.stdout || ''), /PREVIEW_PRODUCTION_SUPABASE_BLOCKED/);

// The strict offline guard must still permit local preview HTTP traffic even
// when Node supplies host as "127.0.0.1:PORT" rather than host/port separately.
const loopback = spawnSync(process.execPath, [
  '--eval',
  `const http = require('node:http');
   const server = http.createServer((_req, res) => { res.writeHead(200); res.end('loopback-ok'); });
   server.listen(0, '127.0.0.1', async () => {
     try {
       const { port } = server.address();
       const response = await fetch('http://127.0.0.1:' + port + '/health');
       const body = await response.text();
       if (response.status !== 200 || body !== 'loopback-ok') process.exitCode = 1;
     } catch (error) {
       console.error(error);
       process.exitCode = 1;
     } finally {
       server.close(() => process.exit(process.exitCode || 0));
     }
   });`,
], {
  cwd: root,
  encoding: 'utf8',
  timeout: 10_000,
  env: {
    ...process.env,
    STUDIOFLOW_PREVIEW_ISOLATION: '1',
    NODE_OPTIONS: `--require=${preload}`,
  },
});
assert.equal(loopback.status, 0,
  `loopback preview HTTP must remain reachable under the offline guard: ${loopback.stderr || loopback.stdout}`);

console.log('PASS: production Supabase requests fail before transport while local preview HTTP remains reachable.');
