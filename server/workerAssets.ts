import type { Request as ExpressRequest, RequestHandler, Response as ExpressResponse } from 'express';
import { isAbsolute, relative, resolve, sep } from 'node:path';

export interface WorkerAssetsBinding {
  fetch: (request: globalThis.Request) => Promise<globalThis.Response>;
}

const FORWARDED_HEADERS = [
  'accept',
  'if-modified-since',
  'if-none-match',
  'range',
] as const;

async function serveAsset(
  binding: WorkerAssetsBinding,
  req: ExpressRequest,
  res: ExpressResponse,
  assetPath: string,
): Promise<boolean> {
  const pathname = assetPath.startsWith('/') ? assetPath : `/${assetPath}`;
  const incomingUrl = new URL(req.originalUrl || '/', 'https://nexorasalon.online');
  const target = new URL(pathname, incomingUrl.origin);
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
  const response = await assetFetch(new globalThis.Request(target, { method, headers }));
  if (response.status === 404) return false;

  res.status(response.status);
  response.headers.forEach((value, name) => {
    if (!['connection', 'transfer-encoding'].includes(name.toLowerCase())) {
      res.setHeader(name, value);
    }
  });

  if (method === 'HEAD' || response.status === 204 || response.status === 304 || !response.body) {
    res.end();
  } else {
    res.end(Buffer.from(await response.arrayBuffer()));
  }
  return true;
}

/**
 * Express static-file middleware backed by the Cloudflare ASSETS binding.
 * Local Node/Render/Vercel execution continues to use express.static instead.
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
