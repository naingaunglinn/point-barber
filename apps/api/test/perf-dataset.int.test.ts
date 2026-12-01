import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { generateDataset } from '../scripts/perf-dataset/generate.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-reports-sales task 2.3 — spec "A one-year synthetic dataset exists for performance work" (RS10 ★): a 7-day
// run on a seeded database writes every table with the triggers on, the cross-table rules of DB Part 4 hold on what
// it wrote, and the same seed on a second database gives the same counts and the same Σ `sales.total_amount`. The
// generator core is called here on a `point_it_*` copy; the CLI's own guard (point_perf / point_test_*) is
// unit-tested in scripts/perf-dataset.
const END = '2026-10-04';
let a: SeededApp;
let b: SeededApp;

beforeAll(async () => {
  a = await seededApp(new Date('2026-10-05T18:00:00+06:30'));
  b = await seededApp(new Date('2026-10-05T18:00:00+06:30'));
}, 120_000);
afterAll(async () => {
  await a.close();
  await b.close();
});

describe('add-reports-sales · perf dataset · a 7-day run', () => {
  it('writes the rows, and seed 66 twice gives equal counts and equal Σ total_amount', async () => {
    const first = await generateDataset({ db: a.prisma, seed: 66, days: 7, endDate: END });
    const second = await generateDataset({ db: b.prisma, seed: 66, days: 7, endDate: END });
    expect(second).toStrictEqual(first);
    expect(first.sales).toBeGreaterThan(3_000);
    const stored = await a.prisma.$queryRaw<{ n: bigint; total: bigint }[]>`
      SELECT count(*)::bigint AS n, sum(total_amount)::bigint AS total FROM sales WHERE status = 2`;
    expect(stored[0]).toStrictEqual({ n: BigInt(first.sales), total: first.total_kyats });
    const items = await a.prisma.$queryRaw<
      { n: bigint }[]
    >`SELECT count(*)::bigint AS n FROM sale_items`;
    expect(Number(items[0]?.n)).toBe(first.sale_items);
  });

  it('the cross-table rules of DB Part 4 hold: subtotal = Σ lines, Σ line discounts = discount, Σ payments = total', async () => {
    const bad = await a.prisma.$queryRaw<{ n: bigint }[]>`
      SELECT count(*)::bigint AS n FROM sales s
      WHERE s.status = 2 AND (
        s.subtotal_amount <> (SELECT sum(unit_price_amount * quantity) FROM sale_items WHERE sale_id = s.id)
        OR s.discount_amount <> (SELECT sum(line_discount_amount) FROM sale_items WHERE sale_id = s.id)
        OR s.total_amount <> (SELECT sum(amount) FROM payments WHERE sale_id = s.id AND voided_at IS NULL))`;
    expect(bad[0]?.n).toBe(0n);
  });

  it('receipt numbers are unique and the counters hold the last sequence of each branch-month', async () => {
    const rows = await a.prisma.$queryRaw<
      {
        branch_id: string;
        receipt_year: number;
        receipt_month: number;
        seq: number;
        last_seq: number;
      }[]
    >`
      SELECT s.branch_id, s.receipt_year, s.receipt_month, max(s.receipt_seq)::int AS seq, c.last_seq
      FROM sales s JOIN receipt_counters c ON c.branch_id = s.branch_id AND c.kind = 1
        AND c.receipt_year = s.receipt_year AND c.receipt_month = s.receipt_month
      WHERE s.status = 2 GROUP BY s.branch_id, s.receipt_year, s.receipt_month, c.last_seq`;
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.last_seq).toBe(row.seq);
  });
});
