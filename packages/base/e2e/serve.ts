/**
 * Starts the app on a fresh, throwaway database, and logs to a file so tests can find the emails it sends.
 * Usage: serve.ts <mode> <port> [name], where the mode picks a `.dev.vars.<mode>` file, and the name keeps two
 * sites in one mode apart.
 */
import { execSync, spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';

const [mode, port, name = mode] = process.argv.slice(2);
const run = path.join(import.meta.dirname, '.run', name!);
const state = path.join(run, 'state');
rmSync(run, { recursive: true, force: true });
mkdirSync(run, { recursive: true });
execSync(
  `npx cf d1 migrations apply 00000000-0000-4000-8000-000000000000 --local --mode ${mode} --persist-to "${state}"`,
  {
    stdio: 'inherit',
  },
);

const log = createWriteStream(path.join(run, 'dev.log'));
const server = spawn(`npx react-router dev --mode ${mode} --port ${port}`, {
  shell: true,
  env: { ...process.env, STATE_DIR: state },
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stdout.pipe(log);
server.stderr.pipe(log);
server.on('exit', code => process.exit(code ?? 1));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => server.kill(signal));
