import path from 'node:path';
import { cloudflare } from '@cloudflare/vite-plugin';
import { reactRouter } from '@react-router/dev/vite';
import { defineConfig } from 'vite';

// Another demo's folder, which may be outside this repo. See demo/index.ts.
const demoDir = process.env.DEMO_DIR && path.resolve(import.meta.dirname, process.env.DEMO_DIR);

export default defineConfig({
  // Settings differ, so servers running side by side would keep discarding a shared cache.
  cacheDir: demoDir ? 'node_modules/.vite-other-demo' : 'node_modules/.vite',
  resolve: { alias: demoDir ? { '#demo': path.join(demoDir, 'index.ts') } : {} },
  // Found only when a staff page first opens, which would reload that page in the middle of a click.
  optimizeDeps: { include: ['drizzle-orm', 'drizzle-orm/sqlite-core'] },
  plugins: [
    cloudflare({ persistState: process.env.STATE_DIR ? { path: process.env.STATE_DIR } : true }),
    reactRouter(),
  ],
  // On every interface, so phones on the network can reach it. Passkeys need https or localhost.
  server: {
    host: true,
    port: 5290,
    strictPort: true,
    fs: { allow: ['../..', ...(demoDir ? [demoDir] : [])] },
  },
});
