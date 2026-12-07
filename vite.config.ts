import { readFileSync } from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { ghPages404, ghPagesPreview } from './vite-plugins/ghPages.ts';
import { manifest } from './vite-plugins/manifest.ts';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

/** GitHub Pages project site: https://zemenno.github.io/mtg-score/ */
export const BASE = '/mtg-score/';

export default defineConfig({
  base: BASE,
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      // Public icons are already matched by globPatterns; avoid duplicate precache entries.
      includeManifestIcons: false,
      manifest: manifest(BASE),
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        // 404.html is a byte-for-byte copy of index.html for GitHub Pages; never needed offline.
        globIgnores: ['404.html'],
        navigateFallback: 'index.html',
        clientsClaim: true,
        cleanupOutdatedCaches: true,
      },
      devOptions: { enabled: false },
    }),
    ghPages404(),
    ghPagesPreview(),
  ],
  preview: {
    port: 4173,
    strictPort: true,
  },
});
