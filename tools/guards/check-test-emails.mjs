// Tests and fixtures use only `.test` and example.com e-mail addresses (CG-SEC-11 · add-ci-guards
// D10). Strings and comments are both read: a real address in a comment is as bad. A user name
// directly after `://` (a Sentry DSN) is not an address. db/source/ is not read (hashed copies).
// Checks the repository it lives in; `--root=<dir>` checks another tree (tests).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { report, rootFromArgs, walk } from './lib/source.mjs';

const CG = 'CG-SEC-11';
const ADDRESS = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]*[A-Za-z])+/g;
const SCOPES = ['apps', 'packages', 'e2e', 'tools', 'db'];
const TEST_FOLDERS = ['apps/api/test/', 'e2e/', 'packages/shared/src/testing/'];

/** A test or fixture file: *.test.*, *.spec.*, a test folder, or a folder called fixtures. */
export function isTestFile(path) {
  if (path.startsWith('db/source/')) return false;
  return (
    /\.(?:test|spec)\.[^/]+$/.test(path) ||
    TEST_FOLDERS.some((folder) => path.startsWith(folder)) ||
    path.split('/').slice(0, -1).includes('fixtures')
  );
}

/** True when the domain is `*.test` or example.com, in any letter case. */
export function isFixtureDomain(address) {
  const domain = address.slice(address.lastIndexOf('@') + 1).toLowerCase();
  return domain.endsWith('.test') || domain === 'example.com';
}

/** The hits `{ path, line, message, cg }` of the tree under `root`. */
export function findTestEmails(root) {
  const hits = [];
  const paths = walk(root, { scopes: SCOPES, extensions: [''], fixtures: true }).filter(isTestFile);
  for (const path of paths) {
    const buffer = readFileSync(join(root, path));
    if (buffer.includes(0)) continue; // a binary file
    buffer
      .toString('utf8')
      .split('\n')
      .forEach((text, index) => {
        for (const match of text.matchAll(ADDRESS)) {
          if (text.slice(0, match.index).endsWith('://') || isFixtureDomain(match[0])) continue;
          hits.push({
            path,
            line: index + 1,
            message: `e-mail address "${match[0]}" is not a fixture address; use an invented one at point.test, for example aung@point.test`,
            cg: CG,
          });
        }
      });
  }
  return hits;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(
    report(
      'check-test-emails',
      findTestEmails(rootFromArgs(import.meta.url)),
      'only fixture addresses',
    ),
  );
}
