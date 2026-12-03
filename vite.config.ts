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
        login: resolve(__dirname, 'login.html'),
      },
      onwarn(warning, warn) {
        if (
          warning.code === 'MODULE_LEVEL_DIRECTIVE' ||
          (warning.message && warning.message.includes('use client'))
        ) {
          return;
        }
        warn(warning);
      },
    },
  },
});
