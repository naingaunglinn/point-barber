import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// add-public-website-pages task 4.1 (design D6 · R1): the cache directive is on for the whole app
// (`experimental.useCache`), but only the site's loaders cache. The staff tree reads the session on every request, so no staff file — and no loader
// outside lib/site — carries the `'use cache'` directive.
const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SOURCE = /\.tsx?$/;
const DIRECTIVE = /^\s*['"]use cache(?::\s*\w+)?['"]/m;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sources(path);
    return SOURCE.test(entry.name) && !entry.name.includes('.test.') ? [path] : [];
  });
}

const usesCache = (path: string) => DIRECTIVE.test(readFileSync(path, 'utf8'));
const names = (paths: string[]) => paths.map((path) => relative(WEB, path)).sort();

describe('the cache is the site tree only', () => {
  it('no file under app/staff or components of the staff app uses the cache directive', () => {
    const staff = [
      ...sources(join(WEB, 'app/staff')),
      ...sources(join(WEB, 'components')).filter((path) => !path.includes('/components/site/')),
    ];
    expect(names(staff.filter(usesCache))).toEqual([]);
  });

  it('no lib folder but lib/site uses the cache directive', () => {
    const libs = sources(join(WEB, 'lib')).filter((path) => !path.includes('/lib/site/'));
    expect(names(libs.filter(usesCache))).toEqual([]);
  });

  it('the staff Today page renders per request: it exports no cache profile and no static params', () => {
    const today = readFileSync(join(WEB, 'app/staff/(authed)/page.tsx'), 'utf8');
    expect(today).not.toMatch(/export const (dynamic|revalidate)|generateStaticParams/);
  });
});
