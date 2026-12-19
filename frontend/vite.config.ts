import { defineConfig, searchForWorkspaceRoot } from 'vite';
import react from '@vitejs/plugin-react';
import { TanStackRouterVite } from '@tanstack/router-plugin/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { resolve } from 'node:path';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

// API server URL for dev proxy
const apiUrl = process.env.API_URL || 'http://localhost:3011';
const devHost = process.env.VITE_HOST || 'localhost';

// The release workflow passes the version in (VITE_APP_VERSION); a build or dev server without it reads the
// repository's VERSION, so Settings never shows a stale number from package.json.
if (!process.env.VITE_APP_VERSION || process.env.VITE_APP_VERSION === 'dev') {
  try {
    process.env.VITE_APP_VERSION = readFileSync(resolve(__dirname, '../VERSION'), 'utf8').trim();
  } catch {
    // No VERSION beside the app (the Docker stage copies only frontend/): keep what was given.
  }
}

// node_modules and the Frameer submodule can be symbolic links to another directory. Vite serves only
// files under its allow list, and a font a stylesheet points at (Geist) is not in the module graph, so the links'
// real paths are allowed too.
function realPath(path: string): string[] {
  try {
    return [realpathSync(path)];
  } catch {
    return [];
  }
}
const fsAllow = [searchForWorkspaceRoot(process.cwd()), ...realPath(resolve(__dirname, 'node_modules')), ...realPath(resolve(__dirname, 'src/frameer'))];

export default defineConfig({
  plugins: [
    react(),
    TanStackRouterVite(),
    VitePWA({
      strategies: 'generateSW',
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons/*.png', 'icons/*.svg'],
      manifest: false, // Use existing public/manifest.json
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,ico,png,svg,woff2}'],
        // Live broadcasts is an opt-in extra loaded on first use (components/tv/LazyTv): its chunks are not precached,
        // so an install that never switches it on never downloads them (and it needs the network anyway).
        globIgnores: ['**/assets/Tv*-*.js', '**/assets/tv-*.{js,css}', '**/assets/useTvKeys-*.js'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024, // 5 MB
        runtimeCaching: [
          {
            // Cache feed icons from the API
            urlPattern: /\/v1\/feeds\/[^/]+\/icon/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'feed-icons-cache',
              expiration: {
                maxEntries: 200,
                maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            // Cache book covers — rarely change
            urlPattern: /\/v1\/books\/[^/]+\/cover/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'book-covers',
              expiration: {
                maxEntries: 200,
                maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            // API list responses — network-first with 5s timeout fallback to cache
            urlPattern: /\/v1\/(entries|feeds|categories|me|feeds\/counters)/,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-responses',
              expiration: {
                maxEntries: 30,
                maxAgeSeconds: 24 * 60 * 60, // 1 day
              },
              networkTimeoutSeconds: 5,
              cacheableResponse: {
                statuses: [200],
              },
            },
          },
        ],
        navigateFallbackDenylist: [
          /^\/v1\//,
          /^\/api\//, // PocketBase: sign-in, token renewal, the claim link
          /^\/files\//,
          /^\/art\//,
          /^\/health/,
          /^\/cover\//,
          /^\/manifest\.json$/,
          /^\/favicon/,
          /^\/sw\.js$/,
          /^\/registerSW\.js$/,
        ],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
      '@frameer': resolve(__dirname, './src/frameer/src'),
    },
  },
  server: {
    host: devHost,
    port: 3000,
    strictPort: true,
    fs: { allow: fsAllow },
    proxy: {
      '/v1': {
        target: apiUrl,
        changeOrigin: true,
      },
      '/art': {
        target: apiUrl,
        changeOrigin: true,
      },
      '/files': {
        target: apiUrl,
        changeOrigin: true,
      },
      '/api': {
        target: apiUrl,
        changeOrigin: true,
      },
      '/health': {
        target: apiUrl,
        changeOrigin: true,
      },
      '/cover-proxy': {
        target: apiUrl,
        changeOrigin: true,
      },
      '/cover': {
        target: apiUrl,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
