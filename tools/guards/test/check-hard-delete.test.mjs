import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const guard = resolve(dirname(fileURLToPath(import.meta.url)), '../check-hard-delete.mjs');
const roots = [];

/** A temporary repository tree: { path: contents }. */
function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'check-hard-delete-'));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

function run(root) {
  const result = spawnSync(process.execPath, [guard, `--root=${root}`], { encoding: 'utf8' });
  return { status: result.status, out: result.stdout, err: result.stderr };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const MESSAGE =
  'hard delete without a "// hard-delete: <source ID>" comment on this line or the line above (CG-DB-11)';
const LOGIN = 'apps/api/src/modules/auth/repositories/login.repository.ts';
const IMMUTABILITY = 'apps/api/test/immutability.int.test.ts';
const DELETE_MANY =
  'const { count } = await this.prisma.login_otps.deleteMany({ where: { expires_at: { lt: now } } });';
const REAL_TREE = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

/** The lines of a file: `lines[n]` is line n (1-based); the others are empty. */
function lines(byLine) {
  const last = Math.max(...Object.keys(byLine).map(Number));
  return `${Array.from({ length: last }, (_, i) => byLine[i + 1] ?? '').join('\n')}\n`;
}

describe('tools/guards/check-hard-delete.mjs (§24 row 35 · CG-DB-11)', () => {
  // Scenario: `deleteMany` without a comment fails, with the comment above passes
  it('fails on deleteMany without a comment and passes with the comment above', () => {
    const failing = run(tree({ [LOGIN]: lines({ 158: DELETE_MANY }) }));
    expect(failing.status).toBe(1);
    expect(failing.err).toBe(`check-hard-delete: ${LOGIN}:158 — ${MESSAGE}\n`);
    const passing = run(
      tree({
        [LOGIN]: lines({
          157: '// hard-delete: API-PERM-06 (expired OTP purge)',
          158: DELETE_MANY,
        }),
      }),
    );
    expect(passing.err).toBe('');
    expect(passing.status).toBe(0);
    expect(passing.out).toBe('check-hard-delete: ok — every hard delete names its source\n');
  });

  // Scenario: Raw `DELETE FROM` fails, the comment on the same line and an empty comment differ
  it('reads the same-line comment, and an empty comment is no comment', () => {
    const { status, err } = run(
      tree({
        [IMMUTABILITY]: lines({
          210: "await sqlError(`DELETE FROM payments WHERE id = '${id}'`)",
          245: "await sqlError(`DELETE FROM sale_items WHERE id = '${id}'`); // hard-delete: D-DAT-05",
          270: "await sqlError(`DELETE FROM sale_items WHERE id = '${id}'`); // hard-delete:",
        }),
      }),
    );
    expect(status).toBe(1);
    expect(err).toBe(
      `check-hard-delete: ${IMMUTABILITY}:210 — ${MESSAGE}\ncheck-hard-delete: ${IMMUTABILITY}:270 — ${MESSAGE}\n`,
    );
  });

  it('reads a Prisma delete on tx, db, prisma and client, with or without this', () => {
    const { err } = run(
      tree({
        'apps/api/src/a.ts': [
          'await tx.sales.delete({ where: { id } });',
          'await this.db.sales.delete({ where: { id } });',
          'await prisma.sales.delete({ where: { id } });',
          'await this.client.sales.delete({ where: { id } });',
          'await tx.sales.deleteMany({});',
        ].join('\n'),
      }),
    );
    expect(err.trim().split('\n')).toHaveLength(5);
  });

  it('reads a lower-case delete from in a string, but not one in a comment', () => {
    const { err } = run(
      tree({
        'apps/api/src/a.ts':
          'const q = `delete from visits`;\n// DELETE FROM visits\n/* DELETE FROM x */\n',
      }),
    );
    expect(err).toBe(`check-hard-delete: apps/api/src/a.ts:1 — ${MESSAGE}\n`);
  });

  // Scenario: A Map and a storage service are not database deletes
  it('does not report Map, Set or storage deletes', () => {
    const { status, err } = run(
      tree({
        'apps/api/src/modules/auth/google/google-state.ts': 'this.pending.delete(key);\n',
        'apps/api/src/modules/sales/receipts/receipt-files.ts':
          'await this.storage.delete(key);\nparams.delete("a");\nseen.delete(x);\n',
      }),
    );
    expect(err).toBe('');
    expect(status).toBe(0);
  });

  it('does not read a folder outside apps, packages, e2e and tools', () => {
    const { status } = run(
      tree({ 'db/scripts/check-baseline.mjs': 'sql(`DELETE FROM visits`);\n' }),
    );
    expect(status).toBe(0);
  });

  // Scenario: A made-up ignore comment does not hide a hit
  it('is not silenced by an ignore comment or a comment two lines above', () => {
    const { status, err } = run(
      tree({
        'apps/api/src/a.ts':
          '// guard-ignore check-hard-delete\nawait tx.sales.deleteMany({}); // nolint\n\n// hard-delete: X\n\nawait tx.sales.deleteMany({});\n',
      }),
    );
    expect(status).toBe(1);
    expect(err.trim().split('\n')).toHaveLength(2);
  });

  it('the real tree passes once every hard delete carries its comment', () => {
    expect(run(REAL_TREE).status).toBe(0);
  });
});
