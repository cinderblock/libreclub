/**
 * Starts the app on a fresh, throwaway database, and logs to a file so tests can find the emails it sends.
 * Usage: serve.ts <mode> <port> [name] [--built], where the mode picks a `.dev.vars.<mode>` file, and the name keeps
 * two sites in one mode apart. `--built` builds the app and serves that, as it would be deployed.
 */
import { execSync, spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({ options: { built: { type: 'boolean' } }, allowPositionals: true });
const [mode, port, name = mode] = positionals;
const run = path.join(import.meta.dirname, '.run', name!);
const state = path.join(run, 'state');
rmSync(run, { recursive: true, force: true });
mkdirSync(run, { recursive: true });
execSync(`node migrate.ts ${mode} --persist-to "${state}"`, { stdio: 'inherit' });

const log = createWriteStream(path.join(run, 'dev.log'));
const env = { ...process.env, STATE_DIR: state, CACHE_NAME: name };
if (values.built) execSync(`bunx react-router build --mode ${mode}`, { stdio: 'inherit', env });
const start = values.built ? 'vite preview' : 'react-router dev';
const server = spawn(`bunx ${start} --mode ${mode} --port ${port}`, {
  shell: true,
  env,
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stdout.pipe(log);
server.stderr.pipe(log);
server.on('exit', code => process.exit(code ?? 1));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => server.kill(signal));
