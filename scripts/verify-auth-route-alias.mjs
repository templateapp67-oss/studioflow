import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
const compile = (path) => transformSync(readFileSync(path, 'utf8'), { loader: 'ts', format: 'esm' }).code;
const routes = await import('data:text/javascript;base64,' + Buffer.from(compile('src/lib/authRoutes.ts')).toString('base64'));
for (const path of ['/signup', '/signup/', '/sign-up']) {
  assert.equal(routes.isAuthEntryPath(path), true);
  assert.equal(routes.authModeForPath(path), 'signup');
  assert.equal(routes.authCallbackPath(path), '/login?auth=signup');
}
assert.equal(routes.authCallbackPath('/signup', '?role=customer'), '/login?role=customer&auth=signup');
assert.equal(routes.isAuthEntryPath('/login'), true);
assert.equal(routes.isPlainOwnerAuthLocation('/signup', '?create=1'), false);
const server = readFileSync('server.ts', 'utf8');
assert.equal((server.match(/login\|sign-in\|sign-up\|signup/g) || []).length, 2);
const api = readFileSync('api/storefront.ts', 'utf8');
assert.match(api, /'sign-up', 'signup', 'staff'/);
assert.ok(api.includes("hostname.endsWith('.onrender.com')"));
console.log('Auth route aliases and retired platform-host protections passed');
