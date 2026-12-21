// Cloudflare Workers + iconv-lite 0.4.24: Wrangler's browser resolution
// replaces Node-only streams and extension modules with empty stubs, although
// nodejs_compat exposes process.versions.node and activates the stream code.
// See https://github.com/cloudflare/workers-sdk/issues/9309.
// Keep the real Node implementations; never stub or bypass Express body parsing.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';

export function patchIconvBrowserMappings(manifest) {
  if (manifest.name !== 'iconv-lite' || manifest.version !== '0.4.24') {
    throw new Error('Unexpected iconv-lite dependency: review the Worker compatibility patch');
  }
  if (!manifest.browser || typeof manifest.browser !== 'object') {
    throw new Error('Unexpected iconv-lite browser metadata: review the Worker compatibility patch');
  }
  let changed = false;
  for (const key of ['./lib/streams', './lib/extend-node']) {
    if (!Object.hasOwn(manifest.browser, key)) continue;
    if (manifest.browser[key] !== false) throw new Error('Unexpected iconv-lite browser mapping: ' + key);
    delete manifest.browser[key];
    changed = true;
  }
  return changed;
}

export function prepareWorkerNodeDependencies(requireFrom = createRequire(import.meta.url)) {
  const fromExpress = createRequire(requireFrom.resolve('express/package.json'));
  const fromParser = createRequire(fromExpress.resolve('body-parser/package.json'));
  const fromRawBody = createRequire(fromParser.resolve('raw-body/package.json'));
  const manifests = new Set([fromParser.resolve('iconv-lite/package.json'), fromRawBody.resolve('iconv-lite/package.json')]);
  for (const file of manifests) {
    const manifest = JSON.parse(readFileSync(file, 'utf8'));
    if (patchIconvBrowserMappings(manifest)) {
      writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n');
    }
  }
  console.log('Prepared locked iconv-lite Node stream implementations for Cloudflare Worker bundling.');
}
