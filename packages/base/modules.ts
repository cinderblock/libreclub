/** What a site is built with. Runs on the machine that builds it, never in the Worker. */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const packages = path.resolve(import.meta.dirname, '..');

/** What a demo's `deploy.json` says about building it. Empty for a club's own site. */
function demoBuild(mode: string): { modules?: string[]; website?: boolean } {
  if (!mode.startsWith('demo')) return {};
  const file = path.resolve(import.meta.dirname, process.env.DEMO_DIR ?? 'demo', 'deploy.json');
  return JSON.parse(readFileSync(file, 'utf8')) as ReturnType<typeof demoBuild>;
}

/** Whether the build makes the home page once, as a file. `"website": true` in a demo's `deploy.json` asks for it. */
export const hasStaticHome = (mode: string) => demoBuild(mode).website === true;

/**
 * The folder names, next to this package, of the modules to include. `MODULES` lists them with commas. A demo
 * can list its own in `deploy.json`.
 */
export function moduleNames(mode: string): string[] {
  const names = process.env.MODULES?.split(',').filter(Boolean) ?? demoBuild(mode).modules ?? [];
  for (const name of names)
    if (!/^[a-z][a-z-]*$/.test(name) || !existsSync(moduleFile(name, 'routes.ts')))
      throw new Error(`There is no module called "${name}"`);
  return names;
}

export const moduleFile = (name: string, file: string) => path.join(packages, name, file);
