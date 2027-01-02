import { defineConfig, loadEnv } from 'vite';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { getAppBuildId } from './scripts/buildId';

// Browser-only template splitting. The esbuild SSR renderer and source-level
// tests keep synchronous imports so server HTML never renders a lazy fallback.
const splitStorefrontTemplates = {
  name: 'split-storefront-templates',
  enforce: 'pre' as const,
  apply: 'build' as const,
  transform(source: string, id: string) {
    if (!id.replace(/\\/g, '/').endsWith('/src/components/CustomerSalonWebsite.tsx')) return;
    const pattern = /^import\s*\{\s*(KeshKraftWebsite|AureliaBeautyWebsite|VogueNoirWebsite|HairSpaWebsite|DermacureWebsite|BodhiTreeWebsite|PrismChromaWebsite|ShringaarRoyalWebsite|IronInkWebsite|ArchFlutterWebsite|VedaSanjeevaniWebsite|LuxuryEditorialWebsite|AuraUnisexWebsite)\s*\}\s*from\s*(['"])([^'"]+)\2;\s*$/gm;
    let count = 0;
    const code = source.replace(pattern, (_match, name: string, _quote: string, modulePath: string) => {
      count++;
      return 'const ' + name + ' = React.lazy(() => import(' + JSON.stringify(modulePath) + ').then(module => ({ default: module.' + name + ' })));';
    });
    if (count !== 13) throw new Error('Expected 13 storefront template imports, found ' + count);
    // Declarations must follow the React import (React.lazy executes eagerly).
    const declarations = code.match(/^const \w+Website = React\.lazy\(.*$/gm) || [];
    const without = code.replace(/^const \w+Website = React\.lazy\(.*$/gm, '');
    const anchor = "import React,{useEffect,useMemo,useRef,useState} from 'react';";
    if (!without.includes(anchor) || declarations.length !== count) throw new Error('Storefront lazy import anchor changed');
    return { code: without.replace(anchor, anchor + '\n' + declarations.join('\n')), map: null };
  },
};

/** A production bundle without its own project settings must not be built. */
const requireSupabaseEnv = {
  name: 'require-supabase-env',
  apply: 'build' as const,
  config(_config: unknown, { mode }: { mode: string }) {
    const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env };
    const missing = [];
    if (!env.VITE_SUPABASE_URL) missing.push('VITE_SUPABASE_URL');
    if (!env.VITE_SUPABASE_PUBLISHABLE_KEY && !env.VITE_SUPABASE_ANON_KEY) missing.push('VITE_SUPABASE_PUBLISHABLE_KEY');
    if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  },
};

export default defineConfig({
  define: { __APP_BUILD_ID__: JSON.stringify(getAppBuildId()) },
  plugins: [requireSupabaseEnv, splitStorefrontTemplates, react(), tailwindcss()],
  // The hosted preview proxy serves the app from a *.e2b.app host.
  server: { host: '0.0.0.0', allowedHosts: ['.e2b.app', 'localhost', '127.0.0.1'] },
  preview: { host: '0.0.0.0', allowedHosts: ['.e2b.app', 'localhost', '127.0.0.1'] },
  build: {
    // The prerenderer reads this manifest to link each marketing route's own CSS
    // chunk, so a code-split document still paints styled before hydration.
    manifest: true,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        storefront: resolve(__dirname, 'storefront-shell.html'),
        login: resolve(__dirname, 'login.html'),
        customer: resolve(__dirname, 'customer-app/index.html'),
      },
      output: {
        // Explicit chunks preserve synchronous storefront SSR imports while
        // separating independently cacheable browser libraries and templates.
        manualChunks(id) {
          const path = id.replace(/\\/g, '/');
          if (path.includes('/node_modules/')) {
            if (/\/node_modules\/(react|react-dom|scheduler)\//.test(path)) return 'vendor-react';
            if (path.includes('/node_modules/@supabase/')) return 'vendor-supabase';
            if (/\/node_modules\/(motion|framer-motion|motion-dom|motion-utils)\//.test(path)) return 'vendor-motion';
          }
          // Keep shared helpers in Rollup's automatic chunks; only isolate
          // the independent storefront component modules.
          const template = path.match(/\/src\/components\/(?:veda-sanjeevani\/|keshkraft\/|aurelia\/)?(KeshKraft|AureliaBeauty|VogueNoir|HairSpa|Dermacure|BodhiTree|PrismChroma|ShringaarRoyal|IronInk|ArchFlutter|VedaSanjeevani|LuxuryEditorial|AuraUnisex)Website\.tsx$/);
          if (template) return 'storefront-' + template[1].toLowerCase();
        },
        // Manifest route chunks are also imported directly by prerender hydration.
        minifyInternalExports: false,
        onlyExplicitManualChunks: true,
      },
      onwarn(warning, warn) {
        const warningSource = `${warning.id || ''} ${warning.message || ''}`;
        const knownZodAnnotationWarning = warning.code === 'INVALID_ANNOTATION' &&
          /(?:^|[\\/])node_modules[\\/]zod[\\/]v4[\\/]core[\\/](?:util|regexes)\.js/.test(warningSource) &&
          warning.message?.includes('contains an annotation that Rollup cannot interpret due to the position');
        if (
          warning.code === 'MODULE_LEVEL_DIRECTIVE' ||
          (warning.message && warning.message.includes('use client')) ||
          knownZodAnnotationWarning
        ) {
          // Rollup removes these two misplaced PURE comments from Zod itself;
          // suppress only that known benign dependency warning, not app warnings.
          return;
        }
        warn(warning);
      },
    },
  },
});
