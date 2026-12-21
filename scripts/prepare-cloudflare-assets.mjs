import { prepareWorkerNodeDependencies } from './prepare-cloudflare-node-dependencies.mjs';
import { writeFile } from 'node:fs/promises';

prepareWorkerNodeDependencies();

const assetsIgnore = [
  // The CJS renderer is imported by the Worker bundle and must never be public.
  'storefront-renderer.cjs',
  // The Node entry point is server-side and must never be served as a public file.
  'server.cjs',
  // The Vite manifest is build metadata, not a browser asset.
  '.vite/',
  // Source maps can expose server-side implementation details.
  '*.map',
].join('\n') + '\n';

await writeFile('dist/.assetsignore', assetsIgnore, { mode: 0o600 });
console.log('Prepared Cloudflare static assets; private renderer and build metadata are excluded.');
