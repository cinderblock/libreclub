/** Which modules a site is built with. Runs on the machine that builds it, never in the Worker. */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const packages = path.resolve(import.meta.dirname, '..');

/**
 * The folder names, next to this package, of the modules to include. `MODULES` lists them with commas. A demo
 * can list its own in `deploy.json`.
 */
export function moduleNames(mode: string): string[] {
  let names = process.env.MODULES?.split(',').filter(Boolean);
  if (!names && mode.startsWith('demo')) {
    const file = path.resolve(import.meta.dirname, process.env.DEMO_DIR ?? 'demo', 'deploy.json');
    names = (JSON.parse(readFileSync(file, 'utf8')) as { modules?: string[] }).modules;
  }
  for (const name of names ?? [])
    if (!/^[a-z][a-z-]*$/.test(name) || !existsSync(moduleFile(name, 'routes.ts')))
      throw new Error(`There is no module called "${name}"`);
  return names ?? [];
}

export const moduleFile = (name: string, file: string) => path.join(packages, name, file);
