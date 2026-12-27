/** Leaves out the styles of Mantine components that a site doesn't use. Every page waits for its styles. */
import { existsSync, globSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Plugin } from 'vite';

/** Every file in these folders that imports from Mantine, and what it imports. */
function importedNames(folders: string[]) {
  const names = new Set<string>();
  for (const file of folders.flatMap(cwd => globSync('**/*.{ts,tsx}', { cwd }).map(name => path.join(cwd, name)))) {
    for (const [statement, list] of readFileSync(file, 'utf8').matchAll(
      /^import (?:type )?([^;]*?) from '@mantine\/core'/gm,
    )) {
      if (!list!.startsWith('{')) throw new Error(`${file}: name what you import from Mantine`);
      if (statement.startsWith('import type')) continue;
      for (const part of list!.replace(/[{}]/g, '').split(',')) {
        const name = part.trim().split(' as ')[0]!;
        if (name && !name.startsWith('type ')) names.add(name);
      }
    }
  }
  return names;
}

/**
 * The styles of everything these folders use, in the order Mantine has them. It follows Mantine's own imports, so a
 * component brings along the ones it's made of.
 */
export function usedStyles(folders: string[]) {
  const styles = path.dirname(createRequire(import.meta.url).resolve('@mantine/core/styles.css'));
  const modules = path.join(styles, 'esm');
  const read = (name: string) => readFileSync(path.join(styles, 'styles', `${name}.css`), 'utf8');

  const files = new Map<string, string>();
  for (const [, list, from] of readFileSync(path.join(modules, 'index.mjs'), 'utf8').matchAll(
    /import \{([^}]+)\} from "([^"]+)"/g,
  ))
    for (const part of list!.split(',')) files.set(part.trim().split(' as ').at(-1)!, path.join(modules, from!));

  const used = new Set<string>();
  const seen = new Set<string>();
  const follow = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    if (file.endsWith('.module.css.mjs')) {
      used.add(path.basename(file, '.module.css.mjs'));
      return;
    }
    for (const [, from] of readFileSync(file, 'utf8').matchAll(/from "(\.[^"]+)"/g))
      follow(path.resolve(path.dirname(file), from!));
  };
  for (const name of importedNames(folders)) {
    const file = files.get(name);
    if (!file || !existsSync(file)) throw new Error(`Can't find "${name}" in Mantine`);
    follow(file);
  }
  const all = readFileSync(path.join(styles, 'styles.css'), 'utf8');
  return ['baseline', 'default-css-variables', 'global', ...used]
    .map(name => {
      const css = read(name).trim();
      const at = all.indexOf(css);
      if (at < 0) throw new Error(`Mantine's styles.css doesn't have the styles of ${name}`);
      return { css, at };
    })
    .sort((a, b) => a.at - b.at)
    .map(({ css }) => css)
    .join('\n');
}

/** Only when building, so a component added while the dev server runs has its styles. */
export const mantineStyles = (folders: string[]): Plugin => ({
  name: 'libreclub-mantine-styles',
  apply: 'build',
  enforce: 'pre',
  load: id => (/@mantine\/core\/styles\.css$/.test(id.replaceAll('\\', '/')) ? usedStyles(folders) : undefined),
});
