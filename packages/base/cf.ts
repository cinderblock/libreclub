/** Runs Cloudflare's command line. Through Node, because Windows can't start its script by itself. */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const folder = path.join(import.meta.dirname, 'node_modules/cf');
const { bin } = JSON.parse(readFileSync(path.join(folder, 'package.json'), 'utf8')) as { bin: { cf: string } };

export const cf = (...options: string[]) =>
  execFileSync(process.execPath, [path.join(folder, bin.cf), ...options], {
    cwd: import.meta.dirname,
    stdio: 'inherit',
  });
