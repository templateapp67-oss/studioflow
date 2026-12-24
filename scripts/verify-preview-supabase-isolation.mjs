import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentSecurityPolicy } from '../server/httpSecurityHeadersShared.js';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const ci = readFileSync(resolve(root, '.github/workflows/ci.yml'), 'utf8');
const render = readFileSync(resolve(root, '.github/workflows/render-preview.yml'), 'utf8');
const guard = readFileSync(resolve(root, 'scripts/offline-browser.cjs'), 'utf8');
const supabaseClient = readFileSync(resolve(root, 'src/lib/supabase.ts'), 'utf8');
const runner = readFileSync(resolve(root, 'scripts/run-all-verifications.mjs'), 'utf8');

const defaultCsp = contentSecurityPolicy();
assert.equal(defaultCsp.includes('https://studioflow-preview.invalid'), false,
  'default/production CSP must not allow the offline fixture host');
const previewCsp = contentSecurityPolicy({ allowPreviewSupabaseFixture: true });
const previewConnectSrc = previewCsp.split(';').find(directive => directive.trimStart().startsWith('connect-src ')) || '';
assert.ok(previewConnectSrc.includes('https://studioflow-preview.invalid'),
  'strict preview CSP must allow only the explicit offline fixture origin');
assert.equal(previewConnectSrc.includes('zilwgiuiygqqardzutxi.supabase.co'), false,
  'preview CSP must never point the browser at the production project');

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
assert.ok(guard.includes("const enforceSupabaseIsolation = previewIsolation || nodeTestFixture;"),
  'production Supabase host interception must cover both strict previews and Node test fixtures');
assert.ok(guard.includes("if (previewIsolation && host && !local.has(normalizedHost))"),
  'only strict browser preview processes deny non-loopback TCP destinations');
const socketHook = guard.indexOf('const connect = net.Socket.prototype.connect;');
const enforcementMode = guard.indexOf('if (enforceSupabaseIsolation) {');
const enforcementEnd = guard.indexOf('\n}\n\nconst root', enforcementMode);
assert.ok(enforcementMode >= 0 && socketHook > enforcementMode && enforcementEnd > socketHook,
  'Node TCP interception must be installed inside the Supabase isolation guard');
assert.match(guard, /process\.exit\(1\)/);

assert.match(supabaseClient, /STUDIOFLOW_NODE_TEST_FIXTURE/);
assert.match(supabaseClient, /STUDIOFLOW_PREVIEW_ISOLATION/);
assert.match(supabaseClient, /https:\/\/studioflow-preview\.invalid/);
assert.match(runner, /STUDIOFLOW_NODE_TEST_FIXTURE = '1'/);
assert.match(runner, /STUDIOFLOW_PREVIEW_ISOLATION === '1'/);
assert.match(runner, /env\.SUPABASE_URL = 'https:\/\/studioflow-preview\.invalid'/);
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

// Non-browser Node verifiers also fail immediately on the production project.
const nodeFixtureChild = spawnSync(process.execPath, [
  '--eval',
  `void fetch('https://zilwgiuiygqqardzutxi.supabase.co/rest/v1/').catch(() => {}); setTimeout(() => process.exit(0), 300);`,
], {
  cwd: root,
  encoding: 'utf8',
  timeout: 10_000,
  env: {
    ...process.env,
    STUDIOFLOW_NODE_TEST_FIXTURE: '1',
    NODE_OPTIONS: `--require=${preload}`,
  },
});
assert.equal(nodeFixtureChild.status, 1,
  'production Supabase access must terminate Node fixture verifiers immediately');
assert.match((nodeFixtureChild.stderr || '') + (nodeFixtureChild.stdout || ''), /PREVIEW_PRODUCTION_SUPABASE_BLOCKED/);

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

const nodeFixtureLoopback = spawnSync(process.execPath, [
  '--eval',
  `const http = require('node:http');
   const server = http.createServer((_req, res) => { res.writeHead(200); res.end('node-fixture-loopback-ok'); });
   server.listen(0, '127.0.0.1', async () => {
     try {
       const { port } = server.address();
       const response = await fetch('http://127.0.0.1:' + port + '/health');
       const body = await response.text();
       if (response.status !== 200 || body !== 'node-fixture-loopback-ok') process.exitCode = 1;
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
    STUDIOFLOW_NODE_TEST_FIXTURE: '1',
    NODE_OPTIONS: `--require=${preload}`,
  },
});
assert.equal(nodeFixtureLoopback.status, 0,
  `Node fixture verifiers must keep loopback HTTP reachable: ${nodeFixtureLoopback.stderr || nodeFixtureLoopback.stdout}`);

console.log('PASS: production Supabase requests fail before transport in strict and Node fixture preview modes; loopback HTTP remains reachable in both modes.');
