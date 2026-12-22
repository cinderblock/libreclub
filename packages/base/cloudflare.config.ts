import { bindings, defineConfig, triggers } from 'cf/config';
import * as entrypoint from './workers/app.ts' with { type: 'cf-worker' };

/** What `--mode` deploys: a club, or the project's public demo. Every other mode runs on this machine. */
const deployments: Record<string, { name: string; domains?: string[] }> = {
  production: { name: 'libreclub' },
  'demo-site': { name: 'libreclub-demo', domains: ['demo.libreclub.tomsawyerlabs.com'] },
};

export default defineConfig(({ mode = '' }) => ({
  worker: {
    name: 'libreclub',
    ...deployments[mode],
    entrypoint,
    compatibilityDate: '2026-12-01',
    compatibilityFlags: ['nodejs_compat'],
    observability: { enabled: true },
    // Keeps the coming weeks of sessions filled in.
    triggers: [triggers.scheduled({ schedule: '17 9 * * *' })],
    env: {
      // The local ID only names a file on this machine. A deploy finds or creates its own database.
      DB: bindings.d1(
        deployments[mode]
          ? { name: deployments[mode].name }
          : { name: 'libreclub', id: '00000000-0000-4000-8000-000000000000' },
      ),
      EMAIL: bindings.sendEmail({}),
      // Only demo mode uses this, because anyone can change things there. Counted per visitor.
      DEMO_WRITES: bindings.rateLimit({ namespace: '5290', simple: { limit: 30, period: 60 } }),
      // Each club sets these outside the repo. See .dev.vars.example.
      BETTER_AUTH_SECRET: bindings.secret(),
      OWNER_EMAIL: bindings.secret(),
      EMAIL_FROM: bindings.secret(),
      PUBLIC_ORIGIN: bindings.secret(),
      CLUB: bindings.secret(),
    },
  },
}));
