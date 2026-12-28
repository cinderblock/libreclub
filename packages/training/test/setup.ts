import { applyD1Migrations, type D1Migration } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach } from 'vitest';

const { BASE_MIGRATIONS, TRAINING_MIGRATIONS } = env as unknown as Record<string, D1Migration[]>;
await applyD1Migrations(env.DB, BASE_MIGRATIONS!);
await applyD1Migrations(env.DB, TRAINING_MIGRATIONS!, 'training_migrations');

beforeEach(async () => {
  // Children before parents, so foreign keys hold.
  const tables = [
    'training_booking',
    'training_day_off',
    'training_hours',
    'training_coach',
    'pack_rule',
    'booking',
    'session',
  ];
  await env.DB.batch(
    [...tables, 'pack', 'pack_type', 'member', 'auth_user'].map(table => env.DB.prepare(`DELETE FROM ${table}`)),
  );
});
