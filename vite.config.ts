import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { getAppBuildId } from './scripts/buildId';

export default defineConfig({
  define: { __APP_BUILD_ID__: JSON.stringify(getAppBuildId()) },
  plugins: [react(), tailwindcss()],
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
