import type { Request as ExpressRequest, RequestHandler, Response as ExpressResponse } from 'express';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { hasSensitiveAuthParameters } from '../src/lib/authResponseSafety.js';

export interface WorkerAssetsBinding {
  fetch: (request: globalThis.Request) => Promise<globalThis.Response>;
}

const FORWARDED_HEADERS = [
  'accept',
  'if-modified-since',
  'if-none-match',
  'range',
] as const;

// ASSETS is a static-file binding. Do not forward redirect, cookie, auth or
// upstream tracing headers to the public Express response.
const SAFE_RESPONSE_HEADERS = new Set([
  'content-type', 'content-length', 'content-encoding', 'content-range',
  'accept-ranges', 'etag', 'last-modified', 'cache-control', 'expires', 'vary',
]);
// Some Wrangler/asset runtime versions still canonicalize document URLs even
// with html_handling set to none. Resolve only equivalent HTML paths inside
// the ASSETS binding; never follow an external or unrelated redirect.
function documentPath(pathname: string): string | null {
  if (!/^\/[a-zA-Z0-9_/-]*(?:\.html)?$/.test(pathname)) return null;
  return pathname.replace(/\/index\.html$/, '/').replace(/\.html$/, '').replace(/\/$/, '') || '/';
}

function assetRedirectTarget(response: globalThis.Response, target: URL): URL | null {
  if (response.status !== 307 && response.status !== 308) return null;
  const location = response.headers.get('location');
  if (!location) return null;
  let redirect: URL;
  try { redirect = new URL(location, target); } catch { return null; }
  const document = documentPath(target.pathname);
  if (!document || redirect.origin !== target.origin ||
      redirect.pathname === target.pathname || documentPath(redirect.pathname) !== document) return null;
  // Keep the original query and use only the validated path from the binding.
  const next = new URL(target);
  next.pathname = redirect.pathname;
  return next;
}

async function serveAsset(
  binding: WorkerAssetsBinding,
  req: ExpressRequest,
  res: ExpressResponse,
  assetPath: string,
): Promise<boolean> {
  const pathname = assetPath.startsWith('/') ? assetPath : `/${assetPath}`;
  const incomingUrl = new URL(req.originalUrl || '/', 'https://nexorasalon.online');
  // ASSETS is an internal binding, not an outgoing network request. Always
  // address it with the canonical HTTPS origin: the Node adapter can expose
  // an absolute http://127.0.0.1 URL in local dev and the asset runtime then
  // returns its HTTPS upgrade (308) instead of the requested document.
  const target = new URL('https://nexorasalon.online');
  target.pathname = pathname;
  // Preserve query parameters only for the regular static middleware. sendFile
  // paths are fixed build outputs and intentionally do not inherit request query.
  if (assetPath === req.path) target.search = incomingUrl.search;

  const headers = new Headers();
  for (const name of FORWARDED_HEADERS) {
    const value = req.get(name);
    if (value) headers.set(name, value);
  }

  const method = req.method === 'HEAD' ? 'HEAD' : 'GET';
  const assetFetch = binding.fetch.bind(binding);
  let response = await assetFetch(new globalThis.Request(target, { method, headers, redirect: 'manual' }));
  const redirect = assetRedirectTarget(response, target);
  if (redirect) {
    await response.body?.cancel();
    response = await assetFetch(new globalThis.Request(redirect, { method, headers, redirect: 'manual' }));
  }
  if (response.status === 404) return false;

  // A redirect that was not safely chased must never become a public
  // Location header (or a publicly cached redirect) at the application origin.
  if (response.status >= 300 && response.status < 400 && response.status !== 304) {
    await response.body?.cancel();
    res.status(502);
    res.setHeader('Cache-Control', 'no-store');
    res.end();
    return true;
  }

  const sensitive = hasSensitiveAuthParameters(incomingUrl.search);
  res.status(response.status);
  response.headers.forEach((value, name) => {
    const header = name.toLowerCase();
    if (!SAFE_RESPONSE_HEADERS.has(header)) return;
    res.setHeader(name, header === 'cache-control' && sensitive ? 'no-store' : value);
  });
  if (sensitive) res.setHeader('Cache-Control', 'no-store');

  if (method === 'HEAD' || response.status === 204 || response.status === 304 || !response.body) {
    res.end();
  } else {
    res.end(Buffer.from(await response.arrayBuffer()));
  }
  return true;
}

/**
 * Express static-file middleware backed by the Cloudflare ASSETS binding.
 * Local Node/Vercel execution continues to use express.static instead.
 */
export function workerAssetsMiddleware(binding: WorkerAssetsBinding): RequestHandler {
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const assetPath = req.path === '/' ? '/index.html' : (req.path || '/index.html');
    void serveAsset(binding, req, res, assetPath)
      .then((found) => { if (!found) next(); })
      .catch(next);
  };
}

/**
 * Replaces Express's filesystem-based sendFile for known files inside dist/.
 * This keeps the existing route-to-document mapping without relying on a
 * writable/local filesystem inside the Workers isolate.
 */
export function workerSendFileMiddleware(
  binding: WorkerAssetsBinding,
  distDirectory: string,
): RequestHandler {
  const root = resolve(distDirectory);
  return (req, res, next) => {
    const originalSendFile = res.sendFile.bind(res) as (...parameters: any[]) => ExpressResponse;
    res.sendFile = ((filePath: string, ...args: unknown[]) => {
      const absolute = resolve(filePath);
      const relativePath = relative(root, absolute);
      if (!relativePath || relativePath.startsWith('..') || isAbsolute(relativePath)) {
        return originalSendFile(filePath, ...args);
      }

      const assetPath = '/' + relativePath.split(sep).join('/');
      void serveAsset(binding, req, res, assetPath)
        .then((found) => {
          if (found) return;
          const callback = args.find((arg) => typeof arg === 'function') as ((error: Error) => void) | undefined;
          const error = new Error('Cloudflare static asset not found: ' + relativePath);
          if (callback) callback(error);
          else if (!res.headersSent) next(error);
        })
        .catch((error: unknown) => {
          const callback = args.find((arg) => typeof arg === 'function') as ((error: Error) => void) | undefined;
          if (callback) callback(error instanceof Error ? error : new Error('Cloudflare asset request failed.'));
          else next(error);
        });
      return res;
    }) as ExpressResponse['sendFile'];
    next();
  };
}
