import assert from 'node:assert/strict';
import { patchIconvBrowserMappings } from './prepare-cloudflare-node-dependencies.mjs';

const original = {
  name: 'iconv-lite', version: '0.4.24',
  browser: { './lib/streams': false, './lib/extend-node': false, unrelated: './other.js' },
};
assert.equal(patchIconvBrowserMappings(original), true);
assert.deepEqual(original.browser, { unrelated: './other.js' });
assert.equal(patchIconvBrowserMappings(original), false, 'repeat build is idempotent');
assert.throws(() => patchIconvBrowserMappings({ ...original, version: '0.5.0' }), /Unexpected iconv-lite dependency/);
assert.throws(() => patchIconvBrowserMappings({ ...original, browser: { './lib/streams': './unexpected.js' } }), /Unexpected iconv-lite browser mapping/);
assert.throws(() => patchIconvBrowserMappings({ ...original, browser: false }), /Unexpected iconv-lite browser metadata/);
console.log('PASS: narrowly scoped, idempotent Worker stream compatibility patch.');
