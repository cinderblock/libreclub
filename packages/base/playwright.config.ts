import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  // One story told in order, against one database.
  workers: 1,
  use: { ...devices['Pixel 7'], baseURL: 'http://localhost:5291', trace: 'retain-on-failure' },
  webServer: { command: 'node e2e/serve.ts', url: 'http://localhost:5291/health', reuseExistingServer: false },
});
