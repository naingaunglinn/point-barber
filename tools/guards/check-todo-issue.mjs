// A to-do or fix-me marker in a comment carries an issue number (CG-DOC-03 · add-ci-guards D10):
// the marker word, then optionally `:` or `(`, then `#` and digits. Comments are `//` and block
// comments in code and CSS files, `--` and block comments in .sql, `#` in .yml, .yaml and .sh. The
// word in a string is not reported; documents are not scanned. Checks the repository it lives in;
// `--root=<dir>` checks another tree (tests).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { lineOf, report, rootFromArgs, stripComments, walk } from './lib/source.mjs';

const CG = 'CG-DOC-03';
const MESSAGE = 'TODO/FIXME without an issue number; write "TODO #<issue> …"';
const SCOPES = ['apps', 'packages', 'e2e', 'tools', 'db', 'infra'];
const SLASH = ['.ts', '.tsx', '.mts', '.js', '.jsx', '.mjs', '.css'];
const HASH = ['.yml', '.yaml', '.sh'];
const EXTENSIONS = [...SLASH, ...HASH, '.sql'];
const MARKER = /\b(?:TODO|FIXME)\b(?!\s*[:(]?\s*#\d)/g;

/** Only the comment characters of `text` (everything else a space, line breaks kept). */
function commentsOf(path, text) {
  if (SLASH.some((extension) => path.endsWith(extension))) {
    const code = stripComments(text);
    return [...text].map((c, i) => (c !== code[i] || c === '\n' ? c : ' ')).join('');
  }
  const sql = path.endsWith('.sql');
  const out = [];
  let quote = '';
  let comment = false;
  let block = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === '\n') {
      quote = '';
      comment = false;
      out.push(c);
      continue;
    }
    let keep = comment || block;
    if (block) {
      if (c === '*' && text[i + 1] === '/') {
        out.push('*', '/');
        i += 1;
        block = false;
        continue;
      }
    } else if (!comment) {
      if (quote) {
        if (c === quote) quote = '';
      } else if (c === "'" || c === '"') {
        quote = c;
      } else if (sql && c === '-' && text[i + 1] === '-') {
        comment = true;
        keep = true;
      } else if (sql && c === '/' && text[i + 1] === '*') {
        block = true;
        keep = true;
      } else if (!sql && c === '#' && (i === 0 || /\s/.test(text[i - 1]))) {
        comment = true;
        keep = true;
      }
    }
    out.push(keep ? c : ' ');
  }
  return out.join('');
}

/** Code and config files in scope, plus the files in the root folder. */
function files(root) {
  const found = walk(root, { scopes: SCOPES, extensions: EXTENSIONS, fixtures: true });
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isFile() && EXTENSIONS.some((extension) => entry.name.endsWith(extension))) {
      found.push(entry.name);
    }
  }
  return found.sort();
}

/** The hits `{ path, line, message, cg }` of the tree under `root`. */
export function findTodoWithoutIssue(root) {
  const hits = [];
  for (const path of files(root)) {
    const comments = commentsOf(path, readFileSync(join(root, path), 'utf8'));
    for (const match of comments.matchAll(MARKER)) {
      hits.push({ path, line: lineOf(comments, match.index), message: MESSAGE, cg: CG });
    }
  }
  return hits;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(
    report(
      'check-todo-issue',
      findTodoWithoutIssue(rootFromArgs(import.meta.url)),
      'every marker has an issue',
    ),
  );
}
