/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages serves the app from /<repo-name>/. Override with VITE_BASE if the repo is renamed.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const base = env.VITE_BASE ?? (mode === 'production' ? '/Lefioul/' : '/');

  return {
    base,
    plugins: [
      react(),
      VitePWA({
        registerType: 'autoUpdate',
        // Registered from src/app/pwa.ts (update checks + reload), not the bare registerSW.js script.
        injectRegister: false,
        // Disabled in e2e runs so Playwright route mocks are never bypassed by the SW cache.
        disable: env.VITE_DISABLE_PWA === '1',
        includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
        manifest: {
          name: 'LeFioul',
          short_name: 'LeFioul',
          description: 'Trouve la station la moins chère, près de toi.',
          lang: 'fr',
          start_url: base,
          scope: base,
          display: 'standalone',
          orientation: 'portrait',
          background_color: '#0B0B12',
          theme_color: '#0B0B12',
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
          navigateFallback: `${base}index.html`,
          runtimeCaching: [
            {
              // Fuel prices: show cached data instantly, refresh in background.
              urlPattern: /^https:\/\/data\.economie\.gouv\.fr\/api\/.*/,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'fuel-prices',
                expiration: { maxEntries: 50, maxAgeSeconds: 60 * 60 * 24 },
              },
            },
            {
              urlPattern: /^https:\/\/data\.geopf\.fr\/wmts\?.*/,
              handler: 'CacheFirst',
              options: {
                // New name: the old `map-tiles` cache held CARTO tiles and is purged by src/app/pwa.ts.
                cacheName: 'map-tiles-ign',
                // Tiles are fetched with CORS (crossOrigin) → real 200s, never opaque responses.
                cacheableResponse: { statuses: [200] },
                // Retina maps use 4× the tiles of a 1× map, plus the low-res underlay (src/features/map/tiles.ts):
                // 2000 tiles (~45 kB each) covers the usual neighbourhoods. Purged first if storage runs short.
                expiration: { maxEntries: 2000, maxAgeSeconds: 60 * 60 * 24 * 14, purgeOnQuotaError: true },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/,
              handler: 'CacheFirst',
              options: { cacheName: 'fonts', expiration: { maxEntries: 20 } },
            },
          ],
        },
      }),
    ],
    build: {
      target: 'es2022',
      rollupOptions: {
        output: {
          // Long-lived vendor chunks: app deploys don't invalidate them.
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (/[\\/]node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/.test(id)) return 'react';
            if (id.includes('@tanstack')) return 'query';
            if (id.includes('@supabase')) return 'supabase';
            if (id.includes('leaflet')) return 'leaflet';
            if (id.includes('lucide-react')) return 'icons';
            return undefined;
          },
        },
      },
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.ts'],
      include: ['src/**/*.test.{ts,tsx}'],
      css: false,
    },
  };
});
