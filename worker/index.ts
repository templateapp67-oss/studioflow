import { httpServerHandler } from 'cloudflare:node';
import { env } from 'cloudflare:workers';
import storefrontRenderer from '../dist/storefront-renderer.cjs';
import { configureStorefrontRenderer } from '../api/storefront';
import { startServer } from '../server';

const port = 8787;

// The SSR renderer is bundled into the Worker version at deploy time. The
// Node/Vercel path continues loading the generated CJS file from dist/.
configureStorefrontRenderer(
  ((storefrontRenderer as { default?: unknown }).default ?? storefrontRenderer) as never,
);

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
