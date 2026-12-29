import { defineConfig, devices } from '@playwright/test';

/** A busy machine can take minutes to start all of them. */
const server = { reuseExistingServer: false, timeout: 240_000 };

/** The demo limits how much each visitor changes in a minute, so the tests that share it are different visitors. */
const sharedDemo = (visitor: number) => ({
  baseURL: 'http://localhost:5296',
  extraHTTPHeaders: { 'cf-connecting-ip': `192.0.2.${visitor}` },
});

export default defineConfig({
  testDir: 'e2e',
  // Each file is one story told in order, against its own server and database.
  workers: 4,
  // The first request to a cold dev server can take several seconds on a busy machine.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: { ...devices['Pixel 7'], trace: 'retain-on-failure' },
  projects: [
    { name: 'club', testMatch: 'club.test.ts', use: { baseURL: 'http://localhost:5291' } },
    { name: 'demo', testMatch: 'demo.test.ts', use: { baseURL: 'http://localhost:5292' } },
    // On the demo too, which includes every module. Its own server, because the tests change things.
    { name: 'gym', testDir: '../gym/e2e', use: sharedDemo(1) },
    { name: 'staff', testMatch: 'staff.test.ts', use: sharedDemo(2) },
    // After staff's, which fill the sessions that this one books.
    { name: 'calendar', testMatch: 'calendar.test.ts', dependencies: ['staff'], use: sharedDemo(3) },
    // After the calendar's, because what it books shows up there.
    {
      name: 'training',
      testDir: '../training/e2e',
      dependencies: ['calendar'],
      use: sharedDemo(4),
    },
    { name: 'assessments', testDir: '../assessments/e2e', use: sharedDemo(5) },
    { name: 'site', testMatch: 'site.test.ts', use: { baseURL: 'http://localhost:5295' } },
  ],
  webServer: [
    { command: 'node e2e/serve.ts e2e 5291', url: 'http://localhost:5291/health', ...server },
    { command: 'node e2e/serve.ts demo 5292', url: 'http://localhost:5292/health', ...server },
    {
      command: 'node e2e/serve.ts demo 5296 gym',
      url: 'http://localhost:5296/health',
      ...server,
    },
    {
      command: 'node e2e/serve.ts demo 5295 site --built',
      env: { DEMO_DIR: 'e2e/site-demo' },
      url: 'http://localhost:5295/health',
      ...server,
    },
  ],
});
