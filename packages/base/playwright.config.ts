import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  // Each file is one story told in order, against its own server and database.
  workers: 2,
  // The first request to a cold dev server can take several seconds on a busy machine.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: { ...devices['Pixel 7'], trace: 'retain-on-failure' },
  projects: [
    { name: 'club', testMatch: 'club.test.ts', use: { baseURL: 'http://localhost:5291' } },
    { name: 'demo', testMatch: 'demo.test.ts', use: { baseURL: 'http://localhost:5292' } },
  ],
  webServer: [
    { command: 'node e2e/serve.ts e2e 5291', url: 'http://localhost:5291/health', reuseExistingServer: false },
    { command: 'node e2e/serve.ts demo 5292', url: 'http://localhost:5292/health', reuseExistingServer: false },
  ],
});
