import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { Prisma } from '../src/generated/prisma/client.js';
import { type Tx, TransactionRunner } from '../src/common/database/transaction-runner.js';
import { ReportTables, type TableSpec } from '../src/modules/platform/index.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { statementsOf } from './helpers/statements.js';

// add-reports-sales task 1.8 — spec "Every report answers one ReportResult" (P8-RULE-14 · API-DATA-08 · design D5 ·
// CG-DB-09): keyset paging on (sort column, id), `total_rows` and `totals` over the filtered rows, a sort
// allowlist, a fixed number of statements, a breakdown ceiling. The rows are a VALUES list, so no table is read.
let t: SeededApp;
beforeAll(async () => {
  t = await seededApp(new Date('2026-10-05T18:00:00+06:30'));
}, 60_000);
afterAll(() => t.close());

const id = (n: number) => `0198a000-0000-7000-8000-${String(n).padStart(12, '0')}`;
// Five rows; 40 and 40 tie on amount, so the id decides their order.
const ROWS = [
  [1, 10_000, 'a'],
  [2, 40_000, 'b'],
  [3, 40_000, 'c'],
  [4, 5_000, 'd'],
  [5, 20_000, 'e'],
] as const;

const spec: TableSpec = {
  key: 'probe',
  columns: [
    { key: 'receipt', type: 'string', label_key: 'report.probe.receipt' },
    { key: 'total', type: 'money', label_key: 'report.probe.total' },
  ],
  source: Prisma.sql`SELECT id::uuid AS id, receipt, total::bigint AS total FROM (VALUES ${Prisma.join(
    ROWS.map(([n, total, receipt]) => Prisma.sql`(${id(n)}, ${receipt}, ${total}::bigint)`),
  )}) AS v(id, receipt, total)`,
  sorts: { total: { column: 'total', type: 'bigint' } },
  allowed: ['-total', 'total'],
  totals: Prisma.sql`SELECT coalesce(sum(total), 0)::bigint AS total FROM rows`,
};

const snapshot = <T>(work: (tx: Tx) => Promise<T>): Promise<T> =>
  t.app.get(TransactionRunner).snapshot(work);

describe('add-reports-sales · reports-dashboards · ReportTables.page', () => {
  it('pages by keyset without skipping or repeating a tied row, and totals cover every row', async () => {
    const seen: string[] = [];
    let cursor: string | undefined;
    let last: Awaited<ReturnType<typeof ReportTables.page>> | undefined;
    do {
      last = await snapshot((tx) => ReportTables.page(tx, spec, { limit: 2, cursor }));
      seen.push(...last.rows.map((row) => String(row.receipt)));
      expect(last.total_rows).toBe(5);
      expect(last.totals).toStrictEqual({ total: 115_000 });
      cursor = last.next_cursor ?? undefined;
    } while (cursor !== undefined);
    // Default sort -total: 40,000 (b, c by id descending → c, b), 20,000, 10,000, 5,000.
    expect(seen).toStrictEqual(['c', 'b', 'e', 'a', 'd']);
  });

  it('sorts ascending with the opposite key and ends with next_cursor null', async () => {
    const page = await snapshot((tx) => ReportTables.page(tx, spec, { sort: 'total', limit: 100 }));
    expect(page.rows.map((row) => row.total)).toStrictEqual([
      5_000, 10_000, 20_000, 40_000, 40_000,
    ]);
    expect(page.next_cursor).toBeNull();
    expect(page.columns[1]).toMatchObject({ label_key: 'report.probe.total' });
  });

  it('refuses a sort that is not on the allowlist and a cursor of another sort with 400 validation', async () => {
    await expect(
      snapshot((tx) => ReportTables.page(tx, spec, { sort: 'customer_phone' })),
    ).rejects.toMatchObject({ code: 'validation', status: 400 });
    const first = await snapshot((tx) => ReportTables.page(tx, spec, { limit: 1 }));
    await expect(
      snapshot((tx) =>
        ReportTables.page(tx, spec, { sort: 'total', cursor: first.next_cursor ?? '' }),
      ),
    ).rejects.toMatchObject({ code: 'validation' });
  });

  it('answers a malformed cursor with 400 validation, never 500 — a bad id, a value of the wrong type, plain text', async () => {
    const forged = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    for (const cursor of [
      forged({ s: '-total', v: '40000', id: 'y' }),
      forged({ s: '-total', v: 'abc', id: id(2) }),
      forged({ s: '-total', v: 40_000, id: id(2) }),
      'not-base64-json',
    ]) {
      await expect(snapshot((tx) => ReportTables.page(tx, spec, { cursor }))).rejects.toMatchObject(
        {
          code: 'validation',
          status: 400,
        },
      );
    }
  });

  it('sends the same number of statements for any data: one page, one count, one totals', async () => {
    const sent = await statementsOf(() =>
      snapshot((tx) => ReportTables.page(tx, spec, { limit: 2 })),
    );
    // BEGIN, SET TRANSACTION, the timeout, the three queries, COMMIT.
    expect(sent.filter((sql) => /FROM rows|FROM \(VALUES/.test(sql))).toHaveLength(3);
  });

  it('a breakdown above the ceiling is an error, never a cut list', () => {
    const rows = Array.from({ length: 1_001 }, (_, n) => ({ n }));
    expect(() => ReportTables.breakdown('by_day', [], rows)).toThrow(/more than 1000 rows/);
    expect(ReportTables.breakdown('by_day', [], rows.slice(0, 1_000)).rows).toHaveLength(1_000);
  });
});
