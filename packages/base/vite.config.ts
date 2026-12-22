import { cloudflare } from '@cloudflare/vite-plugin';
import { reactRouter } from '@react-router/dev/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    cloudflare({ persistState: process.env.STATE_DIR ? { path: process.env.STATE_DIR } : true }),
    reactRouter(),
  ],
  // On every interface, so phones on the network can reach it. Passkeys need https or localhost.
  server: { host: true, port: 5290, strictPort: true },
});
