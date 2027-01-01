import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const ROOT = process.cwd();
const HOST = '127.0.0.1';
const PORT = 8792;
const WRANGLER_VERSION = '4.153.0';

function prepareAssets() {
  const result = spawnSync(process.execPath, ['scripts/prepare-cloudflare-assets.mjs'], {
    cwd: ROOT,
    env: process.env,
    stdio: 'inherit',
    shell: false,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, 'Cloudflare Worker asset preparation must succeed');
}

function npxInvocation() {
  const npmCli = process.env.npm_execpath;
  if (npmCli) {
    const npxCli = resolve(dirname(npmCli), 'npx-cli.js');
    if (existsSync(npxCli)) {
      return {
        file: process.execPath,
        args: [npxCli, '--yes', `wrangler@${WRANGLER_VERSION}`],
      };
    }
  }
  if (process.platform === 'win32') {
    throw new Error('Run this QA step through npm so npm_execpath can resolve the Windows-safe npx CLI.');
  }
  return { file: 'npx', args: ['--yes', `wrangler@${WRANGLER_VERSION}`] };
}

const ORIGIN = `https://${HOST}:${PORT}`;
const diagnosticsDir = mkdtempSync(join(tmpdir(), 'studioflow-worker-smoke-'));
let requestNumber = 0;

function headerValue(rawHeaders, name) {
  const prefix = `${name.toLowerCase()}:`;
  const line = rawHeaders.split(/\r?\n/).find((entry) => entry.toLowerCase().startsWith(prefix));
  return line ? line.slice(line.indexOf(':') + 1).trim() : '';
}

function request(path, method = 'GET') {
  assert.ok(path.startsWith('/') && !path.startsWith('//'), 'Worker smoke paths must be relative to the loopback origin');
  const headersPath = join(diagnosticsDir, `request-${++requestNumber}.headers`);
  const bodyPath = join(diagnosticsDir, `request-${requestNumber}.body`);
  const args = [
    '--noproxy', '*',
    '--proto', '=https',
    // Wrangler uses a self-signed certificate for its local HTTPS listener.
    // This exception is fixed to 127.0.0.1, never follows redirects, and cannot
    // send a request to a public host.
    '--insecure',
    '--http1.1',
    '--silent',
    '--show-error',
    '--connect-timeout', '3',
    '--max-time', '20',
    '--dump-header', headersPath,
    '--output', bodyPath,
    '--write-out', '%{http_code}',
  ];
  if (method === 'HEAD') args.push('--head');
  args.push(`${ORIGIN}${path}`);

  const result = spawnSync('curl', args, {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 25_000,
    shell: false,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Loopback curl ${method} ${path} failed (exit ${result.status}): ${(result.stderr || '').trim()}`);
  }
  const status = Number((result.stdout || '').trim());
  assert.ok(Number.isInteger(status) && status >= 100 && status <= 599, `curl returned an invalid HTTP status for ${method} ${path}`);
  const rawHeaders = readFileSync(headersPath, 'utf8');
  const body = method === 'HEAD' ? '' : readFileSync(bodyPath, 'utf8');
  return { status, headers: rawHeaders, body };
}

const pause = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

async function stopWorker(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  try {
    if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGTERM');
    else child.kill('SIGTERM');
  } catch {
    // The worker may have exited between the state check and the signal.
  }
  await Promise.race([
    new Promise((resolvePromise) => child.once('exit', resolvePromise)),
    pause(4000),
  ]);
  if (child.exitCode === null && child.signalCode === null) {
    try {
      if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGKILL');
      else child.kill('SIGKILL');
    } catch {
      // Already exited.
    }
  }
}

async function main() {
  prepareAssets();
  const invocation = npxInvocation();
  const args = [
    ...invocation.args,
    'dev',
    '--local',
    '--config', 'wrangler.jsonc',
    '--ip', HOST,
    '--port', String(PORT),
    '--local-protocol', 'https',
    '--infer-origin-from-routes=false',
    '--var', 'STUDIOFLOW_LOCAL_AUDIT:1',
  ];
  console.log(`Starting local Cloudflare Worker with Wrangler ${WRANGLER_VERSION} on https://${HOST}:${PORT}`);
  const child = spawn(invocation.file, args, {
    cwd: ROOT,
    env: process.env,
    stdio: 'inherit',
    shell: false,
    detached: process.platform !== 'win32',
    windowsHide: true,
  });
  let childError = null;
  child.once('error', (error) => { childError = error; });
  try {
    let health = null;
    let lastError = null;
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      if (childError) throw childError;
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error(`Local Wrangler exited before health was ready (code=${child.exitCode}, signal=${child.signalCode})`);
      }
      try {
        health = await request('/api/health');
        if (health.status === 200) break;
        if (health.status === 403) {
          throw new Error('Local Worker health returned 403; route-origin inference has replaced the loopback origin.');
        }
        lastError = new Error(`Local Worker health returned HTTP ${health.status}`);
      } catch (error) {
        if (/returned 403/.test(error.message)) throw error;
        lastError = error;
      }
      await pause(500);
    }
    assert.ok(health && health.status === 200, `Local Worker did not become healthy within 90 seconds: ${lastError?.message || 'no health response'}`);
    assert.equal(
      headerValue(health.headers, 'x-nexora-worker-audit').toLowerCase(),
      'local',
      'Do not send storefront probes until the Worker confirms isolated local-audit mode',
    );

    const workerDocumentRoutes = [
      '/',
      '/pricing',
      '/about',
      '/salon-os',
      '/customer-app',
      '/faq',
      '/b2b-beauty-marketplace',
      '/salon-job-portal',
      '/growth-partner-network',
      '/login',
      '/staff/accept?token=worker-smoke-fixture',
      '/staff/login',
      '/notifications',
    ];
    for (const path of workerDocumentRoutes) {
      const page = await request(path);
      assert.equal(page.status, 200, path + ' must be served by the local Worker');
      assert.match(headerValue(page.headers, 'content-type'), /text\\/html/i, path + ' must serve HTML');
      assert.match(page.body, /<html[\\s>]/i, path + ' must serve a complete HTML document');
    }

    for (const path of ['/server.cjs', '/storefront-renderer.cjs', '/.env']) {
      const response = await request(path);
      assert.equal(response.status, 404, path + ' must remain private');
    }

    const publishedPath = '/?site=nexora-ssr-preview-published-fixture';
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const published = await request(publishedPath);
      assert.equal(published.status, 200, `Published SSR fixture GET attempt ${attempt}`);
      assert.equal(headerValue(published.headers, 'x-nexora-ssr-lookup').toLowerCase(), 'local-fixture');
      assert.ok(published.body.includes('NEXORA Offline SSR Fixture Salon'));
      assert.ok(published.body.includes('nexora-published-site-data'));
    }

    const head = await request(publishedPath, 'HEAD');
    assert.equal(head.status, 200, 'Published SSR fixture HEAD');
    assert.equal(headerValue(head.headers, 'x-nexora-ssr-lookup').toLowerCase(), 'local-fixture');

    const missing = await request('/?site=nexora-ssr-missing-fixture');
    assert.equal(missing.status, 404, 'Missing published salon fixture');
    assert.equal(headerValue(missing.headers, 'x-robots-tag').toLowerCase(), 'noindex');

    console.log('PASS: local Cloudflare Worker SSR GET, HEAD, real renderer and 404; loopback audit mode confirmed.');
  } finally {
    await stopWorker(child);
    rmSync(diagnosticsDir, { recursive: true, force: true });
  }
}

await main();
