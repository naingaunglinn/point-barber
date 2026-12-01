import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const guard = resolve(dirname(fileURLToPath(import.meta.url)), '../check-advisory-locks.mjs');
const roots = [];

/** A temporary repository tree: { path: contents }. */
function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'check-advisory-locks-'));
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

/** A file whose line `line` (1-based) is `text`. */
function atLine(line, text) {
  return `${'\n'.repeat(line - 1)}${text}\n`;
}
const PAYMENTS = 'apps/api/src/modules/sales/repositories/payments.repository.ts';
const SERVICE = 'apps/api/src/modules/platform/idempotency/idempotency.service.ts';
const REPOSITORY = 'apps/api/src/modules/platform/repositories/idempotency.repository.ts';
const OUTSIDE =
  "advisory lock outside a repositories/ file or common/database; take it in the owning module's repository (CG-DB-08)";
const TRY_LOCK =
  'await tx.$queryRaw`SELECT pg_try_advisory_xact_lock(hashtextextended(${`idem:${key}`}, 0)) AS taken`;';
const REAL_TREE = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

describe('tools/guards/check-advisory-locks.mjs (§24 row 33 · CG-DB-08)', () => {
  // Scenario: A session-level lock fails anywhere, the transaction-level ones pass
  it('fails on each of the seven session-level names, with the line', () => {
    const names = [
      'pg_advisory_lock',
      'pg_advisory_lock_shared',
      'pg_try_advisory_lock',
      'pg_try_advisory_lock_shared',
      'pg_advisory_unlock',
      'pg_advisory_unlock_shared',
      'pg_advisory_unlock_all',
    ];
    const text = names.map((name) => `await tx.$executeRaw\`SELECT ${name}(1)\`;`).join('\n');
    const { status, err } = run(
      tree({ [PAYMENTS]: text, 'db/scripts/x.sql': 'SELECT pg_advisory_lock(1);\n' }),
    );
    expect(status).toBe(1);
    expect(err.trim().split('\n')).toEqual([
      ...names.map(
        (name, i) =>
          `check-advisory-locks: ${PAYMENTS}:${i + 1} — session-level advisory lock ${name}; use pg_advisory_xact_lock (CG-DB-08)`,
      ),
      'check-advisory-locks: db/scripts/x.sql:1 — session-level advisory lock pg_advisory_lock; use pg_advisory_xact_lock (CG-DB-08)',
    ]);
  });

  it('prints the line of the spec for a session lock at line 162', () => {
    const { err } = run(
      tree({
        [PAYMENTS]: atLine(
          162,
          'await tx.$executeRaw`SELECT pg_advisory_lock(hashtextextended(${key}, 0))`;',
        ),
      }),
    );
    expect(err).toBe(
      `check-advisory-locks: ${PAYMENTS}:162 — session-level advisory lock pg_advisory_lock; use pg_advisory_xact_lock (CG-DB-08)\n`,
    );
  });

  it('passes the transaction-level locks in a repository', () => {
    const { status, out, err } = run(
      tree({
        [PAYMENTS]: [
          'SELECT pg_advisory_xact_lock(1)',
          'SELECT pg_advisory_xact_lock_shared(1)',
          'SELECT pg_try_advisory_xact_lock(1)',
        ].join('\n'),
      }),
    );
    expect(err).toBe('');
    expect(status).toBe(0);
    expect(out).toBe(
      'check-advisory-locks: ok — only transaction-level locks, taken in repositories\n',
    );
  });

  // Scenario: A lock in a service fails, in a repository passes
  it('fails on a lock in a service and passes the same statement in a repository', () => {
    const failing = run(tree({ [SERVICE]: atLine(33, TRY_LOCK) }));
    expect(failing.status).toBe(1);
    expect(failing.err).toBe(`check-advisory-locks: ${SERVICE}:33 — ${OUTSIDE}\n`);
    const passing = run(tree({ [REPOSITORY]: atLine(33, TRY_LOCK) }));
    expect(passing.status).toBe(0);
    expect(passing.err).toBe('');
  });

  it('allows common/database and fails a module file that is not under repositories/', () => {
    const { err } = run(
      tree({
        'apps/api/src/common/database/transaction-runner.ts': 'SELECT pg_advisory_xact_lock(1)\n',
        'apps/api/src/modules/sales/payments/payments.ts': 'SELECT pg_advisory_xact_lock(1)\n',
        'apps/api/src/modules/sales/repositories/nested/x.ts': 'SELECT pg_advisory_xact_lock(1)\n',
      }),
    );
    expect(err.trim().split('\n')).toEqual([
      `check-advisory-locks: apps/api/src/modules/sales/payments/payments.ts:1 — ${OUTSIDE}`,
      `check-advisory-locks: apps/api/src/modules/sales/repositories/nested/x.ts:1 — ${OUTSIDE}`,
    ]);
  });

  // Scenario: A comment that names the function and a test file are not hits
  it('does not read a comment or a test file of apps/api/src', () => {
    const { status, err } = run(
      tree({
        'apps/api/src/modules/platform/attachments/receipt-files-lock.ts':
          "/** pg_advisory_xact_lock(hashtextextended('receipt:' || entity_id, 0)), held to commit. */\n// pg_advisory_lock is banned\n",
        'apps/api/src/modules/platform/idempotency/idempotency.service.test.ts':
          "await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('idem:k1', 0))`;\n",
        'db/scripts/x.sql': '-- pg_advisory_lock(1)\n/* pg_advisory_unlock_all() */\nSELECT 1;\n',
      }),
    );
    expect(err).toBe('');
    expect(status).toBe(0);
  });

  it('does not read a lock in a test outside apps/api/src (integration tests)', () => {
    const { status } = run(
      tree({ 'apps/api/test/x.int.test.ts': 'SELECT pg_try_advisory_xact_lock(1)\n' }),
    );
    expect(status).toBe(0);
  });

  // Scenario: A made-up ignore comment does not hide a hit
  it('is not silenced by an ignore comment', () => {
    const { status } = run(
      tree({ [PAYMENTS]: '// guard-ignore\nSELECT pg_advisory_lock(1); // nolint\n' }),
    );
    expect(status).toBe(1);
  });

  it('the real tree passes once the idempotency lock is in its repository', () => {
    expect(run(REAL_TREE).status).toBe(0);
  });
});
