import { httpServerHandler } from 'cloudflare:node';
import { env } from 'cloudflare:workers';
import storefrontRenderer from '../dist/storefront-renderer.cjs';
import { configureStorefrontRenderer, configureWorkerPublicStorefrontLookup } from '../api/storefront';
import { startServer } from '../server';

const port = 8787;
// Read the explicit Worker binding, not the bridged Node process environment.
// This is only supplied by the loopback CI launcher, never production config.
const localAudit = String((env as typeof env & { STUDIOFLOW_LOCAL_AUDIT?: string | number }).STUDIOFLOW_LOCAL_AUDIT ?? '') === '1';

// Initialize the minified production renderer once in the startup context,
// which has a separate budget from Free Plan requests. Never move this
// initialization into a request or cache a request-owned import promise.
configureStorefrontRenderer(
  ((storefrontRenderer as { default?: unknown }).default ?? storefrontRenderer) as never,
);
configureWorkerPublicStorefrontLookup(fetch, localAudit);

await startServer({ port, assets: env.ASSETS });
const nodeHandler = httpServerHandler({ port });

export default {
  fetch(request: Request): Promise<Response> {
    // The Node HTTP adapter uses an internal HTTP connection even when
    // the visitor connected over HTTPS. Forward the actual Worker URL
    // scheme, replacing any client-supplied value, so the Express canonical
    // middleware does not redirect HTTPS requests back to themselves.
    const url = new URL(request.url);
    // Never serve synthetic data to a non-loopback URL, even if a test binding
    // were accidentally configured on a deployed Worker.
    if (localAudit && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
      return Promise.resolve(new Response('Local audit is loopback only', { status: 403 }));
    }
    const headers = new Headers(request.headers);
    headers.set('x-forwarded-proto', url.protocol.slice(0, -1));
    const response = nodeHandler.fetch(new Request(request, { headers }));
    if (url.pathname !== '/api/health' || !['GET', 'HEAD'].includes(request.method)) return response;

    // Expose the exact Worker revision from the explicit Wrangler binding.
    // This does not depend on whether process.env population is enabled in the
    // Cloudflare compatibility runtime.
    const workerCommit = String(
      (env as typeof env & { STUDIOFLOW_GIT_COMMIT?: string | number }).STUDIOFLOW_GIT_COMMIT ?? '',
    ).trim();

    // CI must establish that the isolated mode actually started before it
    // sends any storefront request (otherwise that request could hit live DB).
    return response.then(async result => {
      let payload: Record<string, unknown> = {};
      try {
        const body = await result.clone().json();
        if (body && typeof body === 'object' && !Array.isArray(body)) {
          payload = body as Record<string, unknown>;
        }
      } catch {
        // The health contract is still explicit if the Node adapter returns an
        // empty or malformed body; a non-2xx HTTP status remains a failure.
      }
      const responseHeaders = new Headers(result.headers);
      responseHeaders.set('content-type', 'application/json; charset=utf-8');
      responseHeaders.set('cache-control', 'no-store');
      if (localAudit) responseHeaders.set('X-NEXORA-Worker-Audit', 'local');
      const health = {
        ...payload,
        status: result.ok ? 'ok' : 'error',
        commit: workerCommit || null,
      };
      return new Response(request.method === 'HEAD' ? null : JSON.stringify(health), {
        status: result.status,
        statusText: result.statusText,
        headers: responseHeaders,
      });
    });
  },
};
