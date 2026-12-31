import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { workerAssetsMiddleware, workerSendFileMiddleware } from '../server/workerAssets.ts';

async function exercise(path, replies, { method = 'GET', file } = {}) {
  const requests = [];
  const binding = {
    async fetch(request) {
      const url = new URL(request.url);
      // Reproduce the asset runtime's HTTPS-only behavior from the CI log.
      if (url.protocol !== 'https:') return redirect('https://' + url.host + url.pathname);
      assert.equal(url.origin, 'https://nexorasalon.online');
      requests.push([url.pathname, request.method]);
      return replies.shift() ?? new Response(null, { status: 404 });
    },
  };
  let status = 0;
  const headers = new Headers();
  const req = { originalUrl: path, path: new URL(path, 'https://nexorasalon.online').pathname, method, get: () => undefined };
  const result = await new Promise((resolveResult, reject) => {
    const res = {
      status(value) { status = value; return this; },
      setHeader(name, value) { headers.set(name, value); },
      end(body) { resolveResult({ status, headers, body, requests }); },
      sendFile() { reject(new Error('unexpected filesystem call')); },
    };
    const next = (error) => error ? reject(error) : resolveResult({ status: 404, requests });
    if (file) {
      const dist = resolve('dist');
      workerSendFileMiddleware(binding, dist)(req, res, () => res.sendFile(resolve(dist, file)));
    } else {
      workerAssetsMiddleware(binding)(req, res, next);
    }
  });
  return result;
}
const redirect = location => new Response(null, { status: 308, headers: { location } });
const html = () => new Response('<html>ok</html>', { headers: { 'content-type': 'text/html' } });
for (const [path, file, from, to] of [
  ['/', undefined, '/index.html', '/'],
  ['/pricing', undefined, '/pricing', '/pricing/'],
  ['/customer-app', 'customer-app/index.html', '/customer-app/index.html', '/customer-app/'],
  ['/staff/accept?token=fixture', 'index.html', '/index.html', '/'],
  ['/staff/login', 'index.html', '/index.html', '/'],
  ['/notifications', 'index.html', '/index.html', '/'],
  ['/login', 'login.html', '/login.html', '/login'],
]) {
  const result = await exercise(path, [redirect(to), html()], { file });
  assert.equal(result.status, 200, path);
  assert.equal(result.headers.get('location'), null);
  assert.deepEqual(result.requests, [[from, 'GET'], [to, 'GET']]);
  assert.equal(result.body.toString(), '<html>ok</html>');
}
const loopback = await exercise('http://127.0.0.1:4180/', [html()]);
assert.equal(loopback.status, 200, 'absolute HTTP loopback request still serves HTTPS-bound assets');
assert.deepEqual(loopback.requests, [['/index.html', 'GET']]);
const exact = await exercise('/', [html()]);
assert.equal(exact.status, 200);
assert.deepEqual(exact.requests, [['/index.html', 'GET']]);
const head = await exercise('/', [redirect('/'), html()], { method: 'HEAD' });
assert.equal(head.status, 200);
assert.equal(head.body, undefined);
assert.deepEqual(head.requests, [['/index.html', 'HEAD'], ['/', 'HEAD']]);
const notModified = await exercise('/', [new Response(null, { status: 304, headers: { etag: 'fixture-etag', 'cache-control': 'public, max-age=3600' } })]);
assert.equal(notModified.status, 304, '304 is a conditional response, not a redirect');
assert.equal(notModified.headers.get('etag'), 'fixture-etag');
assert.equal(notModified.headers.get('cache-control'), 'public, max-age=3600');
for (const location of ['https://example.com/', '/api/health', '/other', 'https://evil.example/%2f%2fevil.example']) {
  const result = await exercise('/', [redirect(location)]);
  assert.equal(result.status, 502, 'an unchased redirect is not exposed as a public redirect');
  assert.equal(result.headers.get('location'), null);
  assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.equal(result.requests.length, 1, 'do not chase unrelated redirects');
}
const loop = await exercise('/', [redirect('/'), redirect('/index.html')]);
assert.equal(loop.status, 502);
assert.equal(loop.requests.length, 2, 'only one internal retry');
assert.equal(loop.headers.get('cache-control'), 'no-store');

// The fixture proves response filtering only. A malicious asset binding could
// otherwise leak cookies, auth headers, redirects, or public caching.
const sensitive = await exercise('/staff/accept?token=fixture-secret&CODE=other-secret&State=fixture-state', [
  new Response('<html>ok</html>', { headers: {
    'content-type': 'text/html',
    'cache-control': 'public, max-age=31536000',
    'set-cookie': 'session=secret; HttpOnly',
    'authorization': 'Bearer secret',
    'www-authenticate': 'Bearer realm="secret"',
    'x-upstream-secret': 'secret',
    'content-security-policy': 'default-src none',
  } }),
]);
assert.equal(sensitive.status, 200);
assert.equal(sensitive.headers.get('cache-control'), 'no-store');
for (const header of ['set-cookie', 'authorization', 'www-authenticate', 'x-upstream-secret', 'content-security-policy']) {
  assert.equal(sensitive.headers.has(header), false, `${header} must not be forwarded`);
}
assert.equal(sensitive.body.toString(), '<html>ok</html>');
const publicAsset = await exercise('/assets/app.css', [
  new Response('body{}', { headers: { 'content-type': 'text/css', 'cache-control': 'public, max-age=3600' } }),
]);
assert.equal(publicAsset.headers.get('cache-control'), 'public, max-age=3600', 'public static caching remains allowed');
const range = await exercise('/assets/app.css', [
  new Response('bc', { status: 206, headers: {
    'content-type': 'text/css', 'content-length': '2', 'content-range': 'bytes 1-2/10',
    'accept-ranges': 'bytes', 'content-encoding': 'identity',
  } }),
], { method: 'GET' });
assert.equal(range.status, 206);
assert.equal(range.headers.get('content-range'), 'bytes 1-2/10');
assert.equal(range.headers.get('content-length'), '2');
assert.equal(range.headers.get('accept-ranges'), 'bytes');
assert.equal(range.headers.get('content-encoding'), 'identity');

console.log('PASS: Cloudflare ASSETS HTML aliases, app shell, HEAD and redirect bounds; sensitive headers/queries are not publicly forwarded or cached.');
