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
export default httpServerHandler({ port });
