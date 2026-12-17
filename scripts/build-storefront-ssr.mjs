import { build } from 'esbuild';
import { mkdir, readFile, unlink } from 'node:fs/promises';

await mkdir('dist', { recursive: true });
// The published storefront must use a client entry that never imports AppRouter.
 // The regular index.html remains the platform homepage entry and is hydrated
 // synchronously to preserve its existing CLS behavior.
 const builtStorefrontShellHtml = await readFile('dist/storefront-shell.html', 'utf8');
 await unlink('dist/storefront-shell.html');

await build({
  entryPoints: ['server/storefrontRenderer.tsx'],
  outfile: 'dist/storefront-renderer.cjs',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  // Bundle the React/template runtime into the included CJS file. The
  // storefront function loads this file dynamically at runtime, so leaving
  // npm packages external can make Vercel's file tracer omit those modules.
  treeShaking: true,
  legalComments: 'none',
  // Server bundle source maps are intentionally not emitted: dist/ is a
  // public artifact directory and the SSR bundle is loaded dynamically at
  // runtime by the storefront function.
  assetNames: 'assets/[name]-[hash]',
  publicPath: '/',
  loader: {
    '.css': 'empty',
    '.svg': 'file',
    '.png': 'file',
    '.jpg': 'file',
    '.jpeg': 'file',
    '.webp': 'file',
    '.avif': 'file',
    '.gif': 'file',
    '.woff': 'file',
    '.woff2': 'file',
    '.mp4': 'file',
    '.webm': 'file',
  },
  define: {
    'import.meta.env': JSON.stringify({ DEV: false, PROD: true, MODE: 'production' }),
    '__NEXORA_STOREFRONT_ASSET_HTML__': JSON.stringify(builtStorefrontShellHtml),
  },
});
console.log('Built the server-side published salon renderer.');
