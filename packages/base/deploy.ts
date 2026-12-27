/**
 * Puts a club's own site online, or updates it: builds it, updates its database, then deploys. The club's settings
 * come from club.env. See docs/setup.md. `--dry-run` checks everything without changing anything at Cloudflare.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { cf } from './cf.ts';
import { checkPasskeyDomain, parseDeployment } from './server/config.ts';

const file = path.join(import.meta.dirname, 'club.env');
const dryRun = process.argv.includes('--dry-run');

function stop(problem: string): never {
  console.error(`\n${problem}\nNothing was changed. See docs/setup.md.`);
  process.exit(1);
}

if (!existsSync(file)) stop('There is no packages/base/club.env yet. Copy club.env.example and fill it in.');
const names = ['DATABASE_ID', 'BETTER_AUTH_SECRET', 'OWNER_EMAIL', 'EMAIL_FROM', 'PUBLIC_ORIGIN', 'CLUB'];
// What's already set would win over the file, and could belong to another club.
for (const name of [...names, 'MODULES', 'DEMO_DIR']) delete process.env[name];
process.loadEnvFile(file);
const missing = names.filter(name => !process.env[name]);
if (missing.length) stop(`club.env has no ${missing.join(', ')}.`);

const { PUBLIC_ORIGIN = '', CLUB = '', BETTER_AUTH_SECRET = '' } = process.env;
if (BETTER_AUTH_SECRET.length < 32) stop('BETTER_AUTH_SECRET is too short. Make one with: openssl rand -base64 32');
if (
  !URL.canParse(PUBLIC_ORIGIN) ||
  new URL(PUBLIC_ORIGIN).origin !== PUBLIC_ORIGIN ||
  !PUBLIC_ORIGIN.startsWith('https')
)
  stop('PUBLIC_ORIGIN has to look like https://app.example.com, with nothing after it.');
try {
  const deployment = parseDeployment(CLUB);
  checkPasskeyDomain(deployment.passkeyDomain, PUBLIC_ORIGIN);
  if (deployment.demo) stop('CLUB has demo mode on, which would let anyone in and delete everything each night.');
} catch (error) {
  stop(`CLUB isn't right: ${(error as Error).message}`);
}

execFileSync(process.execPath, [path.join(import.meta.dirname, 'node_modules/@react-router/dev/bin.cjs'), 'build'], {
  cwd: import.meta.dirname,
  stdio: 'inherit',
});
// The old version keeps running until the end, so a migration must never break it.
if (!dryRun)
  execFileSync(process.execPath, ['migrate.ts', 'production', process.env.DATABASE_ID!], {
    cwd: import.meta.dirname,
    stdio: 'inherit',
  });
cf('deploy', '--prebuilt', '--mode', 'production', '--secrets-file', file, ...(dryRun ? ['--dry-run'] : []));
