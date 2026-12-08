import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// add-commission-estimate task 1.19 — "Commission figures of one barber reach that barber only…" (CG-SEC-07 · AD-PERM-05 ·
// recorded reading 16): the `Sale` answers and `GET /v1/me/earnings` carry a per-viewer figure and the sale answers have no
// cache rule, so the web app keeps no query beyond the session — no persister, no persisted client. On a shared phone the
// next signed-in barber must never read the previous one's `['earnings']` or sale query from storage. This test finds a
// persister in the dependencies or in the source and fails; a change that adds one must list the queries it leaves out.
const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_DIRS = ['app', 'components', 'lib'];
const PERSISTERS = [
  'persistQueryClient',
  'PersistQueryClientProvider',
  'createSyncStoragePersister',
  'createAsyncStoragePersister',
  'query-persist-client',
  'query-sync-storage-persister',
  'query-async-storage-persister',
  'experimental_createPersister',
  'createPersister',
];

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('add-commission-estimate · the web app persists no query', () => {
  it('no source file names a query persister', () => {
    const offenders = SOURCE_DIRS.flatMap((dir) => sources(join(WEB, dir))).flatMap((file) => {
      const text = readFileSync(file, 'utf8');
      return PERSISTERS.filter((name) => text.includes(name)).map(
        (name) => `${relative(WEB, file)}: ${name}`,
      );
    });
    expect(offenders).toStrictEqual([]);
  });

  it('no dependency of the app is a query persister', () => {
    const manifest = JSON.parse(readFileSync(join(WEB, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const names = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies });
    expect(names.filter((name) => /persist/i.test(name))).toStrictEqual([]);
  });

  it('the check sees the app: it reads the session hook that says its query is never persisted', () => {
    expect(sources(join(WEB, 'lib')).some((file) => file.endsWith('use-me.ts'))).toBe(true);
  });
});
