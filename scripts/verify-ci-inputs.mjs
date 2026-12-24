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
const root = npmLock.packages?.[''];
assert.ok(root, 'package-lock.json is missing its root package record');
for (const section of ['dependencies', 'devDependencies']) assert.deepEqual(root[section] || {}, pkg[section] || {}, 'package.json and package-lock.json root ' + section + ' are out of sync');
assert.equal(npmLock.packages['node_modules/domutils']?.version, '4.1.2', 'package-lock.json must resolve domutils@4.1.2');
const bunLock = readFileSync('bun.lock', 'utf8');
assert.ok(bunLock.includes('"domutils": "^4.1.2"'), 'bun.lock must declare domutils ^4.1.2');
assert.ok(!bunLock.includes('"domutils": "^4.1.0"'), 'bun.lock contains stale domutils ^4.1.0');
console.log('PASS: migration JSON syntax and npm/Bun lockfile consistency validated before dependency installation.');
