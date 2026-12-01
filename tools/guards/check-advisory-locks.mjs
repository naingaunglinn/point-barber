// Advisory locks are transaction-level only, and taken only in a repository or in common/database
// (CG-DB-08 · API-IDEM-06 · §24 row 33). Two rules in one file: a session-level lock anywhere in the
// repository, and any advisory lock in apps/api/src outside those two places. Comments are not read.
// Checks the repository it lives in; `--root=<dir>` checks another tree.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { lineOf, report, rootFromArgs, stripComments, walk } from './lib/source.mjs';

const CG = 'CG-DB-08';
const SESSION_SCOPES = ['apps', 'packages', 'e2e', 'tools', 'db'];
const SESSION_EXTENSIONS = ['.ts', '.tsx', '.js', '.mjs', '.sql'];
const SESSION_LOCK = /\bpg_(?:try_)?advisory_(?:lock|unlock)(?:_shared|_all)?\b/g;
const ANY_LOCK = /\bpg_(?:try_)?advisory_/g;
const ALLOWED_PLACE =
  /^apps\/api\/src\/(?:modules\/[^/]+\/repositories\/[^/]+\.ts|common\/database\/)/;

/** The text of a file without its comments (`--` and block comments in SQL). */
function codeOf(path, text) {
  if (!path.endsWith('.sql')) return stripComments(text);
  const blank = (match) => match.replace(/[^\n]/g, ' ');
  return text.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/--[^\n]*/g, blank);
}

/** Hits for a session-level lock, and for a lock outside a repository or common/database. */
export function findAdvisoryLocks(root) {
  const hits = [];
  for (const path of walk(root, { scopes: SESSION_SCOPES, extensions: SESSION_EXTENSIONS })) {
    const text = codeOf(path, readFileSync(join(root, path), 'utf8'));
    for (const match of text.matchAll(SESSION_LOCK)) {
      hits.push({
        path,
        line: lineOf(text, match.index),
        message: `session-level advisory lock ${match[0]}; use pg_advisory_xact_lock`,
        cg: CG,
      });
    }
    const inSource = path.startsWith('apps/api/src/') && !/\.test\.ts$/.test(path);
    if (inSource && !ALLOWED_PLACE.test(path)) {
      for (const match of text.matchAll(ANY_LOCK)) {
        hits.push({
          path,
          line: lineOf(text, match.index),
          message:
            "advisory lock outside a repositories/ file or common/database; take it in the owning module's repository",
          cg: CG,
        });
      }
    }
  }
  return hits.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const hits = findAdvisoryLocks(rootFromArgs(import.meta.url));
  process.exit(
    report('check-advisory-locks', hits, 'only transaction-level locks, taken in repositories'),
  );
}
