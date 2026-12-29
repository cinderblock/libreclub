import path from 'node:path';
import { cloudflare } from '@cloudflare/vite-plugin';
import { reactRouter } from '@react-router/dev/vite';
import { defineConfig, type Plugin } from 'vite';
import { imagetools } from 'vite-imagetools';
import { mantineStyles } from './mantine-styles.ts';
import { hasStaticHome, moduleFile, moduleNames } from './modules.ts';

// Another demo's folder, which may be outside this repo. See demo/index.ts.
const demoDir = process.env.DEMO_DIR && path.resolve(import.meta.dirname, process.env.DEMO_DIR);

/** Makes `#modules` the list of modules this site is built with. */
const chosenModules = (names: string[]): Plugin => ({
  name: 'libreclub-modules',
  enforce: 'pre',
  resolveId: id => (id === '#modules' ? '\0libreclub-modules' : undefined),
  load(id) {
    if (id !== '\0libreclub-modules') return undefined;
    const imports = names.map((name, i) => `import m${i} from ${JSON.stringify(moduleFile(name, 'index.ts'))};`);
    return `${imports.join('\n')}\nexport default [${names.map((_, i) => `m${i}`).join(', ')}];`;
  },
});

export default defineConfig(({ mode }) => {
  const modules = moduleNames(mode);
  // React Router reads its own files by itself, without this one's settings, but in the same process.
  process.env.MODULES = modules.join(',');
  process.env.STATIC_HOME = hasStaticHome(mode) ? 'yes' : '';
  return {
    // Servers running side by side would keep discarding a shared cache. Tests name theirs: see e2e/serve.ts.
    cacheDir: ['node_modules/.vite', process.env.CACHE_NAME ?? modules, demoDir ? 'other-demo' : []].flat().join('-'),
    // Names this build, for the home page a club saves (serveHome in server/website.ts), and for open pages to tell
    // that there's a newer one (app/stay-current.ts).
    define: { 'import.meta.env.BUILD_ID': JSON.stringify(crypto.randomUUID()) },
    resolve: { alias: demoDir ? [{ find: '#demo', replacement: path.join(demoDir, 'index.ts') }] : [] },
    // Found only when a page for staff or owners first opens, which would reload that page in the middle of a click.
    optimizeDeps: { include: ['@mantine/hooks', 'drizzle-orm', 'drizzle-orm/sqlite-core'] },
    plugins: [
      chosenModules(modules),
      mantineStyles([path.join(import.meta.dirname, 'app'), ...modules.map(name => moduleFile(name, 'app'))]),
      imagetools(),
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
  };
});
