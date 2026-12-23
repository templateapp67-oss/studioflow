import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import https from 'node:https';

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

function request(path, method = 'GET') {
  return new Promise((resolvePromise, rejectPromise) => {
    // TLS verification is bypassed only for the fixed loopback HTTPS listener;
    // no redirect is followed and no request can be sent to a public host.
    const req = https.request({
      hostname: HOST,
      port: PORT,
      path,
      method,
      agent: false,
      rejectUnauthorized: false,
      timeout: 8000,
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
      response.on('end', () => resolvePromise({
        status: response.statusCode,
        headers: response.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    req.on('timeout', () => req.destroy(new Error(`Loopback Worker ${method} ${path} timed out`)));
    req.on('error', rejectPromise);
    req.end();
  });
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
      String(health.headers['x-nexora-worker-audit'] || '').toLowerCase(),
      'local',
      'Do not send storefront probes until the Worker confirms isolated local-audit mode',
    );

    const publishedPath = '/?site=nexora-ssr-preview-published-fixture';
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const published = await request(publishedPath);
      assert.equal(published.status, 200, `Published SSR fixture GET attempt ${attempt}`);
      assert.equal(String(published.headers['x-nexora-ssr-lookup'] || '').toLowerCase(), 'local-fixture');
      assert.ok(published.body.includes('NEXORA Offline SSR Fixture Salon'));
      assert.ok(published.body.includes('nexora-published-site-data'));
    }

    const head = await request(publishedPath, 'HEAD');
    assert.equal(head.status, 200, 'Published SSR fixture HEAD');
    assert.equal(String(head.headers['x-nexora-ssr-lookup'] || '').toLowerCase(), 'local-fixture');

    const missing = await request('/?site=nexora-ssr-missing-fixture');
    assert.equal(missing.status, 404, 'Missing published salon fixture');
    assert.equal(String(missing.headers['x-robots-tag'] || '').toLowerCase(), 'noindex');

    console.log('PASS: local Cloudflare Worker SSR GET, HEAD, real renderer and 404; loopback audit mode confirmed.');
  } finally {
    await stopWorker(child);
  }
}

await main();
