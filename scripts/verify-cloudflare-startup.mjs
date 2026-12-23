import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tsImport } from 'tsx/esm/api';

// The offline verification runner executes .mjs files with plain Node, so
// load the TypeScript dependency graph with the project's installed TS loader.
const { default: storefrontHandler, configureStorefrontRendererLoader } =
  await tsImport('../api/storefront.ts', import.meta.url);

// The worker entry must never evaluate the full SSR bundle during startup.
const entry = readFileSync(new URL('../worker/index.ts', import.meta.url), 'utf8');
assert.doesNotMatch(entry, /^import\s+.*storefront-renderer\.cjs/m);
assert.match(entry, /await import\(['"]\.\.\/dist\/storefront-renderer\.cjs['"]\)/);
const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
assert.equal(config.minify, true);

let loads = 0;
const shell = '<!doctype html><html><body>NEXORA test shell</body></html>';
configureStorefrontRendererLoader(async () => {
  loads += 1;
  if (loads === 1) throw new Error('synthetic renderer initialization failure');
  return {
    getStorefrontShellHtml: () => shell,
    getStorefrontAssetTags: () => '',
    renderPublishedSalonHtml: () => { throw new Error('not used'); },
  };
});

async function request(method = 'GET') {
  const response = {
    code: 0, headers: {}, body: '',
    status(code) { this.code = code; return this; },
    setHeader(name, value) { this.headers[name] = value; },
    send(body) { this.body = body; },
    end() {},
  };
  await storefrontHandler({ method, url: '/?app=1', headers: { host: 'nexorasalon.online' } }, response);
  return response;
}
assert.equal(loads, 0);
assert.equal((await request('POST')).code, 405);
assert.equal(loads, 0);
const failed = await request();
assert.equal(failed.code, 503);
assert.equal(failed.headers['Cache-Control'], 'no-store');
assert.equal(loads, 1);
const results = await Promise.all([request(), request(), request('HEAD')]);
assert.deepEqual(results.map(r => r.code), [200, 200, 200]);
assert.equal(results[0].body, shell);
assert.equal(results[1].body, shell);
assert.equal(results[2].body, '');
assert.equal(loads, 2, 'concurrent and subsequent requests reuse the initialized renderer');
assert.equal((await request()).body, shell);
assert.equal(loads, 2);
console.log('Cloudflare lazy storefront startup regression passed.');
