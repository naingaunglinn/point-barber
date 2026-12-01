// A repository writes only the tables its module owns (CG-ARCH-02 · ADR-001 rule 1 · §24 row 16).
// The owners are read from the "Table ownership" list of docs/engineering/module-map.md; the writes
// from apps/api/src/modules/<module>/repositories/*.ts (comments removed). Reads are not reported.
// Checks the repository it lives in; `--root=<dir>` checks another tree.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { lineOf, report, rootFromArgs, stripComments, walk } from './lib/source.mjs';

const MODULE_MAP = 'docs/engineering/module-map.md';
const CG = 'CG-ARCH-02';
const REPOSITORY = /^apps\/api\/src\/modules\/([^/]+)\/repositories\/[^/]+\.ts$/;
const PRISMA_WRITE =
  /\b(?:tx|db|prisma|client)\s*\.\s*([a-z][a-z0-9_]*)\s*\.\s*(?:createManyAndReturn|createMany|create|updateMany|update|upsert|deleteMany|delete)\s*\(/g;
// `UPDATE` after FOR (a row lock) or DO (the action of an upsert) is not a write to a table.
const RAW_WRITE =
  /\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(?:"?[a-z_][a-z0-9_]*"?\s*\.\s*)?"?([a-z_][a-z0-9_]*)"?/gi;
const LOCK_WORDS = new Set(['for', 'do', 'key']);

/** The text of a "Writes" cell without the parts inside parentheses. */
function withoutParentheses(cell) {
  let depth = 0;
  let inQuote = false;
  let out = '';
  for (const c of cell) {
    if (c === '`') inQuote = !inQuote;
    if (!inQuote && c === '(') depth += 1;
    else if (!inQuote && c === ')' && depth > 0) depth -= 1;
    else if (depth === 0) out += c;
  }
  return out;
}

/** The table names of one "Writes" cell: up to the first ` — ` or the word `reads`; none for `nothing`. */
export function tablesOfCell(cell) {
  const text = withoutParentheses(cell).trim();
  if (text.startsWith('nothing')) return [];
  let cut = text.length;
  let inQuote = false;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '`') inQuote = !inQuote;
    if (inQuote) continue;
    if (
      text.startsWith(' — ', i) ||
      (/^\breads\b/.test(text.slice(i)) && !/\w/.test(text[i - 1] ?? ' '))
    ) {
      cut = i;
      break;
    }
  }
  const head = text.slice(0, cut);
  const quoted = [...head.matchAll(/`([a-z][a-z0-9_]*)`/g)].map((m) => m[1]);
  return quoted.length > 0 ? quoted : (head.match(/[a-z][a-z0-9_]*/g) ?? []);
}

/**
 * The rows of the "Table ownership" section: `{ module, tables }` in file order, or null when the
 * section is missing.
 */
export function readOwnership(markdown) {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => /^## Table ownership\s*$/.test(line));
  if (start === -1) return null;
  const rows = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('## ')) break;
    if (!line.startsWith('|')) continue;
    const cells = line
      .slice(1, line.lastIndexOf('|'))
      .split('|')
      .map((cell) => cell.trim());
    if (cells.length !== 3 || /^[-: ]+$/.test(cells[1]) || cells[1] === 'Writes') continue;
    rows.push({ module: cells[0].replaceAll('`', ''), tables: tablesOfCell(cells[1]) });
  }
  return rows;
}

/** Hits for a table listed under two modules, or for a missing list. */
function listHits(rows) {
  if (rows === null) {
    return [{ path: MODULE_MAP, message: 'module-map.md has no "Table ownership" list', cg: CG }];
  }
  const owners = new Map();
  for (const { module, tables } of rows) {
    for (const table of tables) {
      const list = owners.get(table) ?? [];
      if (!list.includes(module)) list.push(module);
      owners.set(table, list);
    }
  }
  return [...owners]
    .filter(([, list]) => list.length > 1)
    .map(([table, list]) => ({
      path: MODULE_MAP,
      message: `${table} is listed under two modules (${list.join(', ')}) in module-map.md; a table has one owner`,
      cg: CG,
    }));
}

/** The writes in a repository text: `{ table, index }`. */
export function writesIn(text) {
  const writes = [];
  for (const m of text.matchAll(PRISMA_WRITE)) writes.push({ table: m[1], index: m.index });
  for (const m of text.matchAll(RAW_WRITE)) {
    const before = text
      .slice(0, m.index)
      .match(/([A-Za-z]+)\s*$/)?.[1]
      ?.toLowerCase();
    if (m[1].toUpperCase() === 'UPDATE' && LOCK_WORDS.has(before)) continue;
    writes.push({ table: m[2].toLowerCase(), index: m.index });
  }
  return writes.sort((a, b) => a.index - b.index);
}

/** Hits for a bad list, or for a write to a table the module does not own. */
export function findForeignWrites(root) {
  const file = join(root, MODULE_MAP);
  const rows = existsSync(file) ? readOwnership(readFileSync(file, 'utf8')) : null;
  const listed = listHits(rows);
  if (listed.length > 0) return listed;
  const owned = new Map();
  for (const { module, tables } of rows) {
    owned.set(module, new Set([...(owned.get(module) ?? []), ...tables]));
  }
  const hits = [];
  const paths = walk(root, { scopes: ['apps/api/src/modules'], extensions: ['.ts'] });
  for (const path of paths.filter((p) => REPOSITORY.test(p) && !p.endsWith('.test.ts'))) {
    const module = REPOSITORY.exec(path)[1];
    const text = stripComments(readFileSync(join(root, path), 'utf8'));
    for (const { table, index } of writesIn(text)) {
      if (owned.get(module)?.has(table)) continue;
      hits.push({
        path,
        line: lineOf(text, index),
        message: `${module} does not own ${table} (module-map.md, Table ownership); call the owning module's service in the caller's transaction`,
        cg: CG,
      });
    }
  }
  return hits;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const hits = findForeignWrites(rootFromArgs(import.meta.url));
  process.exit(
    report('check-table-ownership', hits, 'every repository writes only its own tables'),
  );
}
