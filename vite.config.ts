import { copyFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { builtMeta } from './src/content/release.ts';

/**
 * GitHub Pages answers any path it has no file for with 404.html. A copy of the app there
 * means a link straight into the panel loads it instead of GitHub's error page.
 */
const spaFallback = (): Plugin => ({
  name: 'admin-404',
  apply: 'build',
  closeBundle() {
    const dist = resolve(import.meta.dirname, 'dist');
    copyFileSync(resolve(dist, 'index.html'), resolve(dist, '404.html'));
  },
});

/** So an open tab can tell that a newer panel was released (src/ui/UpdateNotice.tsx). */
const buildTime = (): Plugin => ({
  name: 'admin-build-time',
  apply: 'build',
  transformIndexHtml: (html) => html.replace('</head>', `  ${builtMeta(new Date())}\n  </head>`),
});

export default defineConfig(({ command, isPreview }) => ({
  // Served at egito-admin.github.io/<repository>/ once deployed, its own origin, apart from
  // the portfolio and Wander. The deploy workflow passes the repository's exact name, since
  // that part of the URL is case-sensitive. Locally it runs at the root.
  base: command === 'build' || isPreview ? (process.env.BASE_PATH ?? '/portfolio-admin-panel/') : '/',
  plugins: [react(), buildTime(), spaFallback()],
  // The CV editor's Typst worker (src/cv/typst.worker.ts) loads its WebAssembly files itself.
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@myriaddreamin/typst.ts', '@myriaddreamin/typst-ts-web-compiler', '@myriaddreamin/typst-ts-renderer'] },
  // 5173 is the address Supabase sign-in and the portfolio function already accept from
  // a local run (Wander uses it too, so the two don't run at the same time).
  server: { port: 5173, strictPort: true },
}));
