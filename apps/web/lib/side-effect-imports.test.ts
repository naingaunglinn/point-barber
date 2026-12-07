import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// `apps/web/package.json` declares `sideEffects` as a list so the bundler may drop what no page uses (the public
// site's first-load JavaScript — add-public-website-pages FE-PERF-01). A module that only registers itself — the
// employee-page tab registry — is imported bare (`import './x';`), and the bundler drops such an import unless the
// module is on that list: the page then renders with no tabs and nothing fails at build time. This test finds every
// bare import in the app and fails when its module is not listed.
const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_DIRS = ['app', 'components', 'lib'];
const BARE_IMPORT = /^import\s+['"]([^'"]+)['"];?\s*$/gm;
const EXTENSIONS = ['.ts', '.tsx'];

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : sources(path);
    const isSource = EXTENSIONS.some((ext) => name.endsWith(ext));
    return isSource && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

function resolved(from: string, specifier: string): string {
  const base = resolve(dirname(from), specifier);
  const file = EXTENSIONS.map((ext) => base + ext).find((path) => {
    try {
      return statSync(path).isFile();
    } catch {
      return false;
    }
  });
  if (file === undefined)
    throw new Error(`${relative(WEB, from)}: no source file for '${specifier}'`);
  return `./${relative(WEB, file).split('\\').join('/')}`;
}

describe('bare imports of the app', () => {
  const listed = (
    JSON.parse(readFileSync(resolve(WEB, 'package.json'), 'utf8')) as { sideEffects: string[] }
  ).sideEffects;

  it('are modules the manifest declares as side effects', () => {
    const missing = SOURCE_DIRS.flatMap((dir) => sources(resolve(WEB, dir))).flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(BARE_IMPORT)]
        .map((match) => match[1] ?? '')
        .filter((specifier) => specifier.startsWith('.') && !specifier.endsWith('.css'))
        .map((specifier) => resolved(file, specifier))
        .filter((module) => !listed.includes(module)),
    );
    expect(missing).toEqual([]);
  });

  it('lists the modules found, so the test is not vacuous', () => {
    expect(listed).toEqual(
      expect.arrayContaining([
        './lib/zod-jitless.ts',
        './lib/employees/employee-tabs.tsx',
        './lib/eligibility/employee-services-tab.tsx',
      ]),
    );
  });
});
