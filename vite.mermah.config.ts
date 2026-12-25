import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/** Puts مِرماح at the root of its own site, with its own home-screen app. */
const ownSite: Plugin = {
  name: 'mermah-own-site',
  enforce: 'post',
  transformIndexHtml: html => html.replace('</head>', '  <link rel="manifest" href="/app.webmanifest" />\n  </head>'),
  generateBundle(_, bundle) {
    bundle['arena/index.html'].fileName = 'index.html';
    const app = JSON.parse(readFileSync('public/arena/app.webmanifest', 'utf8'));
    this.emitFile({ type: 'asset', fileName: 'app.webmanifest', source: JSON.stringify({ ...app, id: '/', start_url: '/', scope: '/' }) });
  }
};

// The second Vercel project builds this from the same code. It must never contain MASAAR's pages.
export default defineConfig({
  mode: 'mermah',
  build: { rollupOptions: { input: 'arena/index.html' } },
  plugins: [react(), tailwindcss(), ownSite]
});
