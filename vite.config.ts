import { copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig, type Plugin } from 'vite';

const CORE_FILES = [
  'tesseract-core-lstm.wasm.js',
  'tesseract-core-lstm.wasm',
  'tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-simd-lstm.wasm',
  'tesseract-core-relaxedsimd-lstm.wasm.js',
  'tesseract-core-relaxedsimd-lstm.wasm',
];

function copyTesseract(targetRoot: string) {
  const coreDest = path.join(targetRoot, 'tesseract-core');
  const workerDest = path.join(targetRoot, 'tesseract');
  mkdirSync(coreDest, { recursive: true });
  mkdirSync(workerDest, { recursive: true });
  const coreSrc = path.resolve('node_modules/tesseract.js-core');
  for (const name of CORE_FILES) {
    copyFileSync(path.join(coreSrc, name), path.join(coreDest, name));
  }
  copyFileSync(
    path.resolve('node_modules/tesseract.js/dist/worker.min.js'),
    path.join(workerDest, 'worker.min.js'),
  );
}

function tesseractAssets(): Plugin {
  return {
    name: 'tesseract-assets',
    configResolved() {
      copyTesseract(path.resolve('public'));
    },
    writeBundle(options) {
      copyTesseract(options.dir ?? path.resolve('dist'));
    },
  };
}

// GitHub Pages project site: https://jonathanm1696.github.io/lens-translate/
const pagesBase = '/lens-translate/';

export default defineConfig({
  base: pagesBase,
  plugins: [
    react(),
    tailwindcss(),
    tesseractAssets(),
    VitePWA({
      injectRegister: null,
      registerType: 'autoUpdate',
      includeAssets: ['favicon.png', 'icons/apple-touch-icon.png', 'samples/cafe-sign-ja.png'],
      manifest: {
        id: pagesBase,
        name: 'Lens Translate',
        short_name: 'Lens',
        description: 'Point your camera at text and read it in English.',
        theme_color: '#09090b',
        background_color: '#09090b',
        display: 'standalone',
        start_url: pagesBase,
        scope: pagesBase,
        lang: 'en',
        categories: ['utilities', 'photo'],
        icons: [
          { src: `${pagesBase}icons/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: `${pagesBase}icons/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: `${pagesBase}icons/icon-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        clientsClaim: true,
        skipWaiting: true,
        navigateFallback: `${pagesBase}index.html`,
        navigateFallbackDenylist: [/\/tesseract\//, /\/samples\//, /\/ocr\//, /\/ort\//],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest,woff2}'],
        globIgnores: ['**/tesseract-core/**', '**/ocr/**', '**/ort/**'],
        runtimeCaching: [
          {
            urlPattern: /\/tesseract-core\/.+/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'tesseract-core',
              expiration: { maxEntries: 4, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /\/ocr\/.+|\.wasm$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'scene-reader',
              expiration: { maxEntries: 6, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /^https:\/\/cdn\.jsdelivr\.net\/npm\/@tesseract\.js-data\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'tessdata',
              expiration: { maxEntries: 12, maxAgeSeconds: 60 * 60 * 24 * 180 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  server: { host: '0.0.0.0', port: 43123, strictPort: true },
  preview: { host: '0.0.0.0', port: 43187, strictPort: true },
});
