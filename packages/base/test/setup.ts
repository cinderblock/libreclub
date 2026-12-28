import { applyD1Migrations, type D1Migration } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach } from 'vitest';

await applyD1Migrations(env.DB, (env as unknown as { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS);

beforeEach(async () => {
  // Children before parents, so foreign keys hold.
  const tables = [
    'club_settings',
    'push_keys',
    'push_device',
    'notice_choice',
    'report',
    'booking',
    'session',
    'session_template',
    'pack',
    'pack_type',
    'pack_rule',
    'member',
    'auth_verification',
    'auth_rate_limit',
    'auth_user',
  ];
  await env.DB.batch(tables.map(table => env.DB.prepare(`DELETE FROM ${table}`)));
});
