import { loadEnv } from 'vite';
import { build } from 'esbuild';
import { mkdir, readFile, unlink } from 'node:fs/promises';

await mkdir('dist', { recursive: true });
// The published storefront must use a client entry that never imports AppRouter.
 // The regular index.html remains the platform homepage entry and is hydrated
 // synchronously to preserve its existing CLS behavior.
 const builtStorefrontShellHtml = await readFile('dist/storefront-shell.html', 'utf8');
 await unlink('dist/storefront-shell.html');


// Keep the selected template styled on the server's first paint, even though
// its browser JavaScript is now a dynamic import. Walk its static CSS graph.
const manifest = JSON.parse(await readFile('dist/.vite/manifest.json', 'utf8'));
const templates = {
  mens_hair_studio: 'src/components/keshkraft/KeshKraftWebsite.tsx',
  aurelia_beauty_parlour: 'src/components/aurelia/AureliaBeautyWebsite.tsx',
  makeup_studio: 'src/components/VogueNoirWebsite.tsx',
  hair_spa: 'src/components/HairSpaWebsite.tsx',
  skincare_clinic: 'src/components/DermacureWebsite.tsx',
  massage_wellness: 'src/components/BodhiTreeWebsite.tsx',
  hair_coloring: 'src/components/PrismChromaWebsite.tsx',
  bridal_lounge: 'src/components/ShringaarRoyalWebsite.tsx',
  tattoo_studio: 'src/components/IronInkWebsite.tsx',
  lash_brow: 'src/components/ArchFlutterWebsite.tsx',
  ayurvedic_spa: 'src/components/veda-sanjeevani/VedaSanjeevaniWebsite.tsx',
  hair_salon: 'src/components/LuxuryEditorialWebsite.tsx',
  unisex_salon: 'src/components/AuraUnisexWebsite.tsx',
};
function collectCss(key, seen = new Set(), css = new Set()) {
  if (seen.has(key)) return css;
  seen.add(key);
  const chunk = manifest[key];
  if (!chunk) throw new Error('Missing storefront manifest chunk: ' + key);
  for (const imported of chunk.imports || []) collectCss(imported, seen, css);
  for (const file of chunk.css || []) css.add(file);
  return css;
}
const templateCss = Object.fromEntries(Object.entries(templates).map(([type, key]) => [type, [...collectCss(key)]]));

const ssrEnv = { ...loadEnv('production', process.cwd(), 'VITE_'), ...process.env };
const rendererBuild = await build({
  metafile: true,
  entryPoints: ['server/storefrontRenderer.tsx'],
  outfile: 'dist/storefront-renderer.cjs',
  bundle: true,
  platform: 'node',
  // Prefer tree-shakeable ESM dependencies when available. The Node default
  // prefers CommonJS, which includes the full icon library and repeatedly
  // wraps its exported namespace during Cloudflare Worker startup.
  mainFields: ['module', 'main'],
  format: 'cjs',
  target: 'node22',
  // Bundle the React/template runtime into the included CJS file. The
  // storefront function loads this file dynamically at runtime, so leaving
  // npm packages external can make Vercel's file tracer omit those modules.
  treeShaking: true,
  minify: true,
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
    'process.env.NODE_ENV': JSON.stringify('production'),
    'import.meta.env': JSON.stringify({
      DEV: false, PROD: true, MODE: 'production',
      VITE_SUPABASE_URL: ssrEnv.VITE_SUPABASE_URL,
      VITE_SUPABASE_PUBLISHABLE_KEY: ssrEnv.VITE_SUPABASE_PUBLISHABLE_KEY || ssrEnv.VITE_SUPABASE_ANON_KEY,
    }),
    '__NEXORA_STOREFRONT_ASSET_HTML__': JSON.stringify(builtStorefrontShellHtml),
    '__NEXORA_STOREFRONT_TEMPLATE_CSS__': JSON.stringify(templateCss),
  },
});
// Keep the expensive CommonJS icon namespace out of the startup graph.
if (Object.keys(rendererBuild.metafile.inputs).some(file => /lucide-react[\\/]dist[\\/]cjs[\\/]/.test(file))) {
  throw new Error('The SSR renderer must use tree-shakeable Lucide ESM modules.');
}
console.log('Built the server-side published salon renderer.');
