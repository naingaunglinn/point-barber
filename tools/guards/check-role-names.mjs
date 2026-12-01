// No comparison against a role name in production code (CG-SEC-02 · add-ci-guards D9): ask for the
// permission code and the scope, never the role. Reads code with comments removed and strings kept.
// Form (a): `<path containing "role"> === 'text'` (either order, also !==, ==, !=) where the path ends
// in a name member (name, name_mm, name_en, roleName, role_name) or, outside apps/web and
// packages/ui, in `role`. Form (b): `['a', 'b'].includes(<such a path>)`. The guard narrows review;
// it does not replace it. Checks the repository it lives in; `--root=<dir>` checks another tree.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { lineOf, report, rootFromArgs, stripComments, walk } from './lib/source.mjs';

const CG = 'CG-SEC-02';
const MESSAGE =
  'comparison against a role name; ask for the permission code and the scope, never the role';
const TEST_FILE = /\.test\.[^/]+$/;
const NAME_MEMBERS = new Set(['name', 'name_mm', 'name_en', 'rolename', 'role_name']);
// The two React folders: an ARIA `el.role === 'dialog'` can occur only there.
const REACT_FOLDERS = ['apps/web/', 'packages/ui/'];

const STRING = String.raw`(?:'[^'\n]*'|"[^"\n]*")`;
const EXPR = String.raw`[\w$]+(?:\s*\??\.\s*[\w$]+|\s*\[[^\]\n]*\])*`;
const OPERATOR = String.raw`(?:===|!==|==|!=)`;
const EXPR_FIRST = new RegExp(String.raw`(?<![\w$.\]])(${EXPR})\s*${OPERATOR}\s*${STRING}`, 'g');
const STRING_FIRST = new RegExp(String.raw`${STRING}\s*${OPERATOR}\s*(${EXPR})`, 'g');
const INCLUDES = new RegExp(
  String.raw`\[\s*(?:${STRING}\s*,?\s*)+\]\s*\.\s*includes\s*\(\s*(${EXPR})\s*\)`,
  'g',
);

/** True when the identifier path is a role name by the rule of D9 for a file in or out of the React folders. */
function isRoleName(path, reactFolder) {
  const compact = path.replace(/\s+/g, '');
  if (!/role/i.test(compact)) return false;
  const last = compact
    .replace(/(\[[^\]]*\])+$/, '')
    .split(/\??\./)
    .pop()
    .toLowerCase();
  if (NAME_MEMBERS.has(last)) return true;
  return !reactFolder && last.endsWith('role');
}

/** Repository paths of the production source files in scope. */
function sourceFiles(root) {
  const scopes = ['apps/api/src', 'apps/web'];
  try {
    for (const entry of readdirSync(join(root, 'packages'), { withFileTypes: true })) {
      if (entry.isDirectory()) scopes.push(`packages/${entry.name}/src`);
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return walk(root, { scopes, extensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs'] }).filter(
    (path) => !TEST_FILE.test(path),
  );
}

/** The hits `{ path, line, message, cg }` of the tree under `root`. */
export function findRoleNames(root) {
  const hits = [];
  for (const path of sourceFiles(root)) {
    const code = stripComments(readFileSync(join(root, path), 'utf8'));
    const reactFolder = REACT_FOLDERS.some((folder) => path.startsWith(folder));
    const lines = new Set();
    for (const pattern of [EXPR_FIRST, STRING_FIRST, INCLUDES]) {
      for (const match of code.matchAll(pattern)) {
        if (isRoleName(match[1], reactFolder)) lines.add(lineOf(code, match.index));
      }
    }
    for (const line of [...lines].sort((a, b) => a - b)) {
      hits.push({ path, line, message: MESSAGE, cg: CG });
    }
  }
  return hits;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(
    report(
      'check-role-names',
      findRoleNames(rootFromArgs(import.meta.url)),
      'no role-name comparison',
    ),
  );
}
