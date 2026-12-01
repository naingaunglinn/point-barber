// A hard delete carries a `// hard-delete: <source ID>` comment (CG-DB-11 · D-DAT-05 · §24 row 35),
// on its own line or the line above. A hard delete is a Prisma `deleteMany(`, a Prisma `delete(` on
// `<tx|db|prisma|client>.<table>`, or a `DELETE FROM` statement in a string; `Map`, `Set` and storage
// `delete` calls are not. The guard checks that an ID is written, not that it exists.
// Checks the repository it lives in; `--root=<dir>` checks another tree.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { lineOf, report, rootFromArgs, stripComments, walk } from './lib/source.mjs';

const SCOPES = ['apps', 'packages', 'e2e', 'tools'];
const EXTENSIONS = ['.ts', '.tsx', '.js', '.mjs'];
const DELETES = [
  /\bdeleteMany\s*\(/g,
  /\b(?:tx|db|prisma|client)\s*\.\s*[a-z][a-z0-9_]*\s*\.\s*delete\s*\(/g,
  /\bDELETE\s+FROM\b/gi,
];
const COMMENT = /\/\/\s*hard-delete:\s*\S/;

/** Hits for each hard delete without the comment on its line or the line above. */
export function findHardDeletes(root) {
  const hits = [];
  for (const path of walk(root, { scopes: SCOPES, extensions: EXTENSIONS })) {
    const original = readFileSync(join(root, path), 'utf8');
    const lines = original.split('\n');
    const text = stripComments(original);
    for (const pattern of DELETES) {
      for (const match of text.matchAll(pattern)) {
        const line = lineOf(text, match.index);
        if (COMMENT.test(lines[line - 1] ?? '') || COMMENT.test(lines[line - 2] ?? '')) continue;
        hits.push({
          path,
          line,
          message:
            'hard delete without a "// hard-delete: <source ID>" comment on this line or the line above',
          cg: 'CG-DB-11',
        });
      }
    }
  }
  return hits.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const hits = findHardDeletes(rootFromArgs(import.meta.url));
  process.exit(report('check-hard-delete', hits, 'every hard delete names its source'));
}
