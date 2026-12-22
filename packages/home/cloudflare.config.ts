import { defineConfig } from 'cf/config';

/** The project's homepage: static files, no Worker code. Its hostname is attached outside this repo. */
export default defineConfig({
  worker: {
    name: 'libreclub-home',
    compatibilityDate: '2026-12-01',
    assets: { notFoundHandling: '404-page' },
  },
});
