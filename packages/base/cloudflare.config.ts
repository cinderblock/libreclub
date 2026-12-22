import { bindings, defineConfig, triggers } from 'cf/config';
import * as entrypoint from './workers/app.ts' with { type: 'cf-worker' };

export default defineConfig(({ mode }) => ({
  worker: {
    name: 'libreclub',
    entrypoint,
    compatibilityDate: '2026-12-01',
    compatibilityFlags: ['nodejs_compat'],
    observability: { enabled: true },
    // Keeps the coming weeks of sessions filled in.
    triggers: [triggers.scheduled({ schedule: '17 9 * * *' })],
    env: {
      // The local ID only names a file on this machine. A deploy finds or creates its own database.
      DB: bindings.d1(
        mode === 'production'
          ? { name: 'libreclub' }
          : { name: 'libreclub', id: '00000000-0000-4000-8000-000000000000' },
      ),
      EMAIL: bindings.sendEmail({}),
      // Each club sets these outside the repo. See .dev.vars.example.
      BETTER_AUTH_SECRET: bindings.secret(),
      OWNER_EMAIL: bindings.secret(),
      EMAIL_FROM: bindings.secret(),
      PUBLIC_ORIGIN: bindings.secret(),
      CLUB: bindings.secret(),
    },
  },
}));
