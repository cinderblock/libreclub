import { bindings, defineConfig, triggers } from 'cf/config';
import * as entrypoint from './workers/app.ts' with { type: 'cf-worker' };

/** What each mode deploys: a club, or the project's public demo. Every other mode runs on this machine. */
const deployments: Record<string, string> = { production: 'libreclub', 'demo-site': 'libreclub-demo' };

/** Each club sets these outside the repo. See .dev.vars.example. */
const clubSettings = {
  OWNER_EMAIL: bindings.secret(),
  EMAIL_FROM: bindings.secret(),
  PUBLIC_ORIGIN: bindings.secret(),
  CLUB: bindings.secret(),
};

/** The public demo has nothing to hide. It never sends email, so its addresses go nowhere. */
const demoSettings = {
  OWNER_EMAIL: bindings.text('owner@demo.invalid'),
  EMAIL_FROM: bindings.text('club@demo.invalid'),
  PUBLIC_ORIGIN: bindings.text('https://demo.libreclub.tomsawyerlabs.com'),
  CLUB: bindings.text(
    JSON.stringify({
      name: 'LibreClub Demo',
      timeZone: 'America/Los_Angeles',
      color: 'teal',
      words: { session: { one: 'class', many: 'classes' }, host: { one: 'coach', many: 'coaches' } },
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
    // The demo answers only on its own hostname.
    ...(mode === 'demo-site' ? { workersDev: false, previewUrls: false } : {}),
    // Keeps the coming weeks of sessions filled in.
    triggers: [triggers.scheduled({ schedule: '17 9 * * *' })],
    env: {
      // The local ID only names a file on this machine. A deploy finds or creates its own database.
      DB: bindings.d1(
        deployments[mode]
          ? { name: deployments[mode] }
          : { name: 'libreclub', id: '00000000-0000-4000-8000-000000000000' },
      ),
      EMAIL: bindings.sendEmail({}),
      // Only demo mode uses this, because anyone can change things there. Counted per visitor.
      DEMO_WRITES: bindings.rateLimit({ namespace: '5290', simple: { limit: 30, period: 60 } }),
      BETTER_AUTH_SECRET: bindings.secret(),
      ...(mode === 'demo-site' ? demoSettings : clubSettings),
    },
  },
}));
