import assert from 'node:assert/strict';
import storefrontHandler from '../api/storefront';

async function request(url: string, host = 'nexorasalon.online') {
  const headers = new Map<string, string>();
  let status = 200;
  let body = '';
  const res = {
    status(code: number) { status = code; return this; },
    setHeader(name: string, value: string) { headers.set(name.toLowerCase(), value); },
    send(value: string) { body = value; },
    end() {},
  };
  await storefrontHandler({ method: 'GET', url, headers: { host } }, res);
  return { status, headers, body };
}

for (const path of [
  '//evil.example', '/\\evil.example', 'https://evil.example',
  '/%2f%2fevil.example', '/%5cevil.example', '/%252f%252fevil.example',
]) {
  const result = await request(`/api/storefront?path=${encodeURIComponent(path)}`);
  assert.equal(result.status, 400, path);
  assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.equal(result.headers.has('location'), false);
  assert.equal(result.body, 'Invalid storefront path');
}
const absolute = await request('https://evil.example/');
assert.equal(absolute.status, 400, 'an absolute request URL cannot change the request origin');
const valid = await request('/api/storefront?path=%2Fterms');
assert.equal(valid.status, 404, 'ordinary same-origin platform paths still follow the existing route policy');
assert.equal(valid.headers.get('x-nexora-ssr-stage'), 'platform-not-found');

console.log('PASS: storefront rewrite rejects external/encoded paths without renderer or network access and preserves valid platform routing.');
