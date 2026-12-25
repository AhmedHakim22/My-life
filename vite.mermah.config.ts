import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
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
    const add = (fileName: string, from: string) => this.emitFile({ type: 'asset', fileName, source: readFileSync(`public/arena/${from}`) });
    for (const name of readdirSync('public/arena')) if (name !== 'app.webmanifest') add(`arena/${name}`, name);
    // Some browsers and Vercel look for these two names whatever the page says.
    add('favicon.ico', 'icon-192.png');
    add('apple-touch-icon.png', 'icon-180.png');
    const app = JSON.parse(readFileSync('public/arena/app.webmanifest', 'utf8'));
    this.emitFile({ type: 'asset', fileName: 'app.webmanifest', source: JSON.stringify({ ...app, id: '/', start_url: '/', scope: '/' }) });

    // What opens without a connection: the script, the styles, the Arabic and English letters and the small icons.
    const page = String((bundle['arena/index.html'] as { source: string | Uint8Array }).source);
    const files = [...Object.keys(bundle).filter(f => /^assets\/(?!.*\.woff2$)|alexandria-(arabic|latin)-wght/.test(f)), 'arena/icon.svg', 'arena/icon-180.png', 'arena/icon-192.png'].map(f => `/${f}`).sort();
    const script = page.match(/<script[^>]+src="([^"]+)"/)![1];
    const version = createHash('sha256').update(page + files.join()).digest('hex').slice(0, 12);
    const worker = readFileSync('arena/sw.js', 'utf8').replace('__VERSION__', version).replace('__SCRIPT__', script).replace("['__FILES__']", JSON.stringify(files));
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: worker });
  }
};

// The second Vercel project builds this from the same code. It must never contain MASAAR's pages.
export default defineConfig({
  mode: 'mermah',
  publicDir: false, // MASAAR's icons are there; ownSite adds مِرماح's
  build: { rollupOptions: { input: 'arena/index.html' } },
  plugins: [react(), tailwindcss(), ownSite]
});
