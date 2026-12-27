/**
 * Updates a database: the base's tables first, then those of each module the site is built with.
 * Usage: node migrate.ts <mode> [database ID] [options for `cf d1 migrations apply`]
 * Without an ID, a demo's comes from its deploy.json, and any other mode uses the database on this machine.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { moduleFile, moduleNames } from './modules.ts';

const LOCAL = '00000000-0000-4000-8000-000000000000';

const [mode = '', ...rest] = process.argv.slice(2);
const given = rest[0]?.startsWith('-') ? undefined : rest.shift();

function demoDatabase() {
  const file = path.resolve(import.meta.dirname, process.env.DEMO_DIR ?? 'demo', 'deploy.json');
  return (JSON.parse(readFileSync(file, 'utf8')) as { database: { id: string } }).database.id;
}

const target = given ? [given] : mode === 'demo-site' ? [demoDatabase()] : [LOCAL, '--local'];
const steps = [
  { dir: 'migrations', table: 'd1_migrations' },
  // Each keeps its own list of what has been applied, so modules can be added to a club at any time.
  ...moduleNames(mode).map(name => ({ dir: moduleFile(name, 'migrations'), table: `${name}_migrations` })),
];
for (const { dir, table } of steps) {
  const cli = path.join(import.meta.dirname, 'node_modules/cf/package.json');
  const { bin } = JSON.parse(readFileSync(cli, 'utf8')) as { bin: string | Record<string, string> };
  const script = path.join(path.dirname(cli), typeof bin === 'string' ? bin : bin.cf!);
  execFileSync(
    process.execPath,
    [script, 'd1', 'migrations', 'apply', ...target, '--mode', mode, '--dir', dir, '--table', table, ...rest],
    { cwd: import.meta.dirname, stdio: 'inherit' },
  );
}
