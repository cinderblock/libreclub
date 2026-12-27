import { applyD1Migrations, type D1Migration } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach } from 'vitest';

const { BASE_MIGRATIONS, GYM_MIGRATIONS } = env as unknown as Record<string, D1Migration[]>;
await applyD1Migrations(env.DB, BASE_MIGRATIONS!);
await applyD1Migrations(env.DB, GYM_MIGRATIONS!, 'gym_migrations');

beforeEach(async () => {
  // Children before parents, so foreign keys hold.
  const tables = ['gym_result', 'gym_part', 'gym_exercise', 'gym_profile', 'member', 'auth_user'];
  await env.DB.batch(tables.map(table => env.DB.prepare(`DELETE FROM ${table}`)));
});
