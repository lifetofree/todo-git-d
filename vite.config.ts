/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// Vite config: React SPA + Tailwind v4 (CSS-first) + vite-plugin-pwa.
// See todo-req.md §3.1 (ADR-001), §3.4 (ADR-004), §3.10 (ADR-010).
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      manifest: {
        name: 'Todo-R',
        short_name: 'Todo-R',
        start_url: '/',
        display: 'standalone',
        background_color: '#f8fafc',
        theme_color: '#4f46e5',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // ADR-010 (amended): runtime caching for the app shell (static assets) only.
      // Task data is NOT runtime-cached — it lives in localStorage + SyncEngine.
      workbox: {
        navigateFallback: '/index.html',
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,ico}'],
        runtimeCaching: [
          {
            urlPattern: ({ request, url }) =>
              url.origin === location.origin &&
              ['style', 'script', 'image', 'font'].includes(request.destination),
            handler: 'CacheFirst',
            options: { cacheName: 'app-shell' },
          },
          {
            urlPattern: ({ request, url }) =>
              url.origin === location.origin && request.mode === 'navigate',
            handler: 'NetworkFirst',
            options: { cacheName: 'app-html' },
          },
        ],
      },
    }),
  ],
  build: {
    target: 'es2022',
    outDir: 'dist',
    sourcemap: true,
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    css: false,
  },
});
