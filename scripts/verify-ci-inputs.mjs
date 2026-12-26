import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readJson = (path) => {
  try { return JSON.parse(readFileSync(path, 'utf8')); }
  catch (error) { throw new Error('Invalid JSON in ' + path + ': ' + error.message, { cause: error }); }
};
const pkg = readJson('package.json');
const npmLock = readJson('package-lock.json');
readJson('docs/integrations/restored-supabase-history.json');
readJson('docs/integrations/observed-production-migration-applications.json');
readJson('docs/integrations/release-pending-migrations.json');

assert.equal(npmLock.lockfileVersion, 3, 'Expected npm lockfile v3');
const npmRoot = npmLock.packages?.[''];
assert.ok(npmRoot, 'package-lock.json is missing its root package record');
for (const section of ['dependencies', 'devDependencies']) {
  assert.deepEqual(
    npmRoot[section] || {},
    pkg[section] || {},
    'package.json and package-lock.json root ' + section + ' are out of sync',
  );
}

// bun.lock is JSONC (trailing commas are valid); parse it rather than relying
// on string fragments so every root dependency is checked on both lockfiles.
const bunLockSource = readFileSync('bun.lock', 'utf8');
let bunLock;
try {
  bunLock = JSON.parse(bunLockSource.replace(/,\s*([}\]])/g, '$1'));
} catch (error) {
  throw new Error('Invalid Bun lockfile JSONC: ' + error.message, { cause: error });
}
assert.equal(bunLock.lockfileVersion, 2, 'Expected Bun lockfile v2');
const bunRoot = bunLock.workspaces?.[''];
assert.ok(bunRoot, 'bun.lock is missing its root workspace record');
for (const section of ['dependencies', 'devDependencies']) {
  assert.deepEqual(
    bunRoot[section] || {},
    pkg[section] || {},
    'package.json and bun.lock root ' + section + ' are out of sync',
  );
}

// Check the package resolutions that were explicitly changed in this PR,
// including the serializer's nested entities major version. A merely-correct
// top-level semver range is not enough when the two lockfiles resolve differently.
assert.equal(npmLock.packages['node_modules/domutils']?.version, '4.1.2',
  'package-lock.json must resolve domutils@4.1.2');
assert.equal(npmLock.packages['node_modules/dom-serializer']?.version, '3.2.0',
  'package-lock.json must resolve dom-serializer@3.2.0');
assert.equal(npmLock.packages['node_modules/dom-serializer/node_modules/entities']?.version, '9.0.0',
  'package-lock.json must resolve nested entities@9.0.0 for dom-serializer');
assert.equal(bunLock.packages?.domutils?.[0], 'domutils@4.1.2',
  'bun.lock must resolve domutils@4.1.2');
assert.equal(bunLock.packages?.['dom-serializer']?.[0], 'dom-serializer@3.2.0',
  'bun.lock must resolve dom-serializer@3.2.0');
assert.equal(bunLock.packages?.['dom-serializer/entities']?.[0], 'entities@9.0.0',
  'bun.lock must resolve nested entities@9.0.0 for dom-serializer');

console.log('PASS: migration JSON syntax, complete npm/Bun root dependency parity, and changed transitive package resolutions validated before installation.');