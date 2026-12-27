import { readFileSync } from 'node:fs';
import path from 'node:path';
import { bindings, defineConfig, triggers } from 'cf/config';
import * as entrypoint from './workers/app.ts' with { type: 'cf-worker' };

/** Where a demo is deployed. `DEMO_DIR` picks another demo's folder: see demo/index.ts. */
const demo = JSON.parse(
  readFileSync(path.resolve(import.meta.dirname, process.env.DEMO_DIR ?? 'demo', 'deploy.json'), 'utf8'),
) as { worker: string; database: { name: string; id: string }; origin: string };

/** `daily` fills in the coming weeks of sessions, or resets a demo. `reminders` sends the ones that are due. */
const crons = JSON.parse(readFileSync(path.resolve(import.meta.dirname, 'workers/crons.json'), 'utf8')) as {
  daily: string;
  reminders: string;
};

/** What each mode deploys: a club, or a public demo. Every other mode runs on this machine. */
const deployments: Record<string, string> = { production: 'libreclub', 'demo-site': demo.worker };

/**
 * Both kinds of deploy migrate the database first, by the same ID. A club's comes from its club.env. Every other
 * mode's ID only names a file on this machine.
 */
const databases: Record<string, { name: string; id?: string }> = {
  production: { name: 'libreclub', ...(process.env.DATABASE_ID ? { id: process.env.DATABASE_ID } : {}) },
  'demo-site': demo.database,
};

/** Each club sets these outside the repo, in club.env. See docs/setup.md. */
const clubSettings = {
  OWNER_EMAIL: bindings.secret(),
  EMAIL_FROM: bindings.secret(),
  PUBLIC_ORIGIN: bindings.secret(),
  CLUB: bindings.secret(),
  // Holds the logo. The demo takes no pictures, so it has no bucket.
  MEDIA: bindings.r2({ name: 'libreclub-media' }),
};

/** The public demo has nothing to hide. It never sends email, so its addresses go nowhere. */
const demoSettings = {
  OWNER_EMAIL: bindings.text('owner@demo.invalid'),
  EMAIL_FROM: bindings.text('club@demo.invalid'),
  PUBLIC_ORIGIN: bindings.text(demo.origin),
  CLUB: bindings.text(
    JSON.stringify({
      timeZone: 'America/Los_Angeles',
      passkeyDomain: new URL(demo.origin).hostname,
      demo: true,
    }),
  ),
};

export default defineConfig(({ mode = '' }) => ({
  worker: {
    name: deployments[mode] ?? 'libreclub',
    entrypoint,
    compatibilityDate: '2026-12-01',
    compatibilityFlags: ['nodejs_compat'],
    observability: { enabled: true },
    // Set by deploy.ts. The first deploy adds the address to the club's domain.
    ...(mode === 'production' && process.env.PUBLIC_ORIGIN
      ? { domains: [new URL(process.env.PUBLIC_ORIGIN).hostname], workersDev: false, previewUrls: false }
      : {}),
    // The demo answers only on its own hostname.
    ...(mode === 'demo-site' ? { workersDev: false, previewUrls: false } : {}),
    // The demo has nobody to remind.
    triggers: (mode === 'demo-site' ? [crons.daily] : [crons.daily, crons.reminders]).map(schedule =>
      triggers.scheduled({ schedule }),
    ),
    env: {
      DB: bindings.d1(databases[mode] ?? { name: 'libreclub', id: '00000000-0000-4000-8000-000000000000' }),
      EMAIL: bindings.sendEmail({}),
      // Only demo mode uses this, because anyone can change things there. Counted per visitor.
      DEMO_WRITES: bindings.rateLimit({ namespace: '5290', simple: { limit: 30, period: 60 } }),
      BETTER_AUTH_SECRET: bindings.secret(),
      ...(mode === 'demo-site' ? demoSettings : clubSettings),
    },
  },
}));
