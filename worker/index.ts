import { httpServerHandler } from 'cloudflare:node';
import { env } from 'cloudflare:workers';
import storefrontRenderer from '../dist/storefront-renderer.cjs';
import { configureStorefrontRenderer, configureWorkerPublicStorefrontLookup } from '../api/storefront';
import { startServer } from '../server';

const port = 8787;

// Initialize the minified production renderer once in the startup context,
// which has a separate budget from Free Plan requests. Never move this
// initialization into a request or cache a request-owned import promise.
configureStorefrontRenderer(
  ((storefrontRenderer as { default?: unknown }).default ?? storefrontRenderer) as never,
);
configureWorkerPublicStorefrontLookup();

await startServer({ port, assets: env.ASSETS });
const nodeHandler = httpServerHandler({ port });

export default {
  fetch(request: Request): Promise<Response> {
    // The Node HTTP adapter uses an internal HTTP connection even when
    // the visitor connected over HTTPS. Forward the actual Worker URL
    // scheme, replacing any client-supplied value, so the Express canonical
    // middleware does not redirect HTTPS requests back to themselves.
    const headers = new Headers(request.headers);
    headers.set('x-forwarded-proto', new URL(request.url).protocol.slice(0, -1));
    return nodeHandler.fetch(new Request(request, { headers }));
  },
};
