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
for (const location of ['https://example.com/', '/api/health', '/other']) {
  const result = await exercise('/', [redirect(location)]);
  assert.equal(result.status, 308);
  assert.equal(result.requests.length, 1, 'do not chase unrelated redirects');
}
const loop = await exercise('/', [redirect('/'), redirect('/index.html')]);
assert.equal(loop.status, 308);
assert.equal(loop.requests.length, 2, 'only one internal retry');
console.log('PASS: Cloudflare ASSETS HTML aliases, app shell, HEAD and redirect bounds.');
