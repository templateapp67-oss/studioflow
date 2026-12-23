import { httpServerHandler } from 'cloudflare:node';
import { env } from 'cloudflare:workers';
import { configureStorefrontRendererLoader } from '../api/storefront';
import { startServer } from '../server';

const port = 8787;

// Bundle the renderer but defer its evaluation until an SSR request. Loading
// every salon template during Worker startup exceeds Cloudflare's CPU budget.
configureStorefrontRendererLoader(async () => {
  const loaded = await import('../dist/storefront-renderer.cjs');
  const value = loaded.default ?? loaded;
  return ((value as { default?: unknown }).default ?? value) as never;
});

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
