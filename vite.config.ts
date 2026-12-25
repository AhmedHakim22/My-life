import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

/** The PWA plugin links MASAAR's manifest on every page. Friends install their own page instead. */
const arenaManifest: Plugin = {
  name: 'arena-manifest',
  enforce: 'post',
  transformIndexHtml: {
    order: 'post',
    handler: (html, { path }) =>
      path.startsWith('/arena/') ? html.replace('href="/manifest.webmanifest"', 'href="/arena/app.webmanifest"') : html
  }
};

export default defineConfig({
  build: {
    rollupOptions: {
      input: { main: 'index.html', arena: 'arena/index.html' }
    }
  },
  // This computer only. To open it on a phone for a while: npm run dev -- --host
  server: { port: 5173 },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'masked-icon.svg'],
      manifest: {
        name: 'مَسار — Personal Life Coach OS',
        short_name: 'مَسار',
        description: 'نظام تشغيل الحياة والتدريب الشخصي الذكي',
        theme_color: '#0b0f19',
        background_color: '#0b0f19',
        display: 'standalone',
        orientation: 'portrait',
        dir: 'rtl',
        lang: 'ar',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png'
          }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        globIgnores: ['arena/**', '**/alexandria-*'], // مِرماح's own
        navigateFallbackDenylist: [/^\/arena(\/|$)/]
      }
    }),
    arenaManifest
  ]
});
