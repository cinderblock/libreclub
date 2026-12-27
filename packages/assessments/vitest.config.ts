import path from 'node:path';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

const migrations = (folder: string) => readD1Migrations(path.join(import.meta.dirname, folder, 'migrations'));

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      miniflare: {
        compatibilityDate: '2026-12-01',
        compatibilityFlags: ['nodejs_compat'],
        d1Databases: ['DB'],
        bindings: { BASE_MIGRATIONS: await migrations('../base'), ASSESSMENTS_MIGRATIONS: await migrations('.') },
      },
    })),
  ],
  resolve: { alias: { '#modules': path.join(import.meta.dirname, 'test/modules.ts') } },
  test: { include: ['test/**/*.test.ts'], setupFiles: ['./test/setup.ts'] },
});
