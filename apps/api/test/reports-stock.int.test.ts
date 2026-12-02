import { type Mmk, PurchaseStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { StockReport } from '../src/modules/inventory/index.js';
import { draftPurchase } from './builders/inventory.js';
import { seedStockScenario } from './builders/report-ops-stock.js';
import { mmt, seedSalesScenario } from './builders/report-scenario.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';
import { statementsOf } from './helpers/statements.js';

// add-reports-operations tasks 1.7, 2.1 – 2.6 — report ⑩ Stock (P8.RPT.11 · P8-RULE-15 ⑩ · P6-RULE-03 / 04 / 06 – 10 /
// 13 · owner D5 · B8 a · OP8 / OP9 ★ · owner OP-M5 = A): levels as of now, the period's movements, usage, write-offs,
// purchases, transfers and counts, and the movements detail. Scenario rows P1, P2, T1, T2, U1 – U3, K1, M1, B1S of
// design.md on the sales rows of row 66. Monday 05/Oct/2026 6:00 PM MMT; U Kyaw Zin is Admin, Ma Hnin Manager (B3),
// Ko Zaw Manager (B1), Ko Aung Barber (B3).
const { B1, B2, B3 } = FIXTURE_IDS.branches;
const { products, productCategories, suppliers } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T18:00:00+06:30');
let t: SeededApp;

beforeAll(async () => {
  t = await seededApp(NOW);
  const sales = await seedSalesScenario(t.prisma);
  await seedStockScenario(t.prisma, { s5ItemId: sales.s5.items[0] ?? '' });
  // A DRAFT and a CANCELLED purchase are never counted (spec "Report ⑩ shows purchases …").
  await draftPurchase(t.prisma, {
    supplier: suppliers.SHWE_HLA,
    lines: [{ branch: B3, product: products.POMADE, quantity: 7, unitCost: 6_000n as Mmk }],
    purchasedAt: mmt('2026-10-02', '09:00'),
  });
  const cancelled = await draftPurchase(t.prisma, {
    supplier: suppliers.SHWE_HLA,
    lines: [{ branch: B3, product: products.SHAMPOO, quantity: 9, unitCost: 3_000n as Mmk }],
    purchasedAt: mmt('2026-10-03', '09:00'),
  });
  await t.prisma.purchases.update({
    where: { id: cancelled.purchaseId },
    data: { status: PurchaseStatus.CANCELLED, cancelled_at: mmt('2026-10-03', '09:30') },
  });
}, 90_000);
afterAll(() => t.close());

const get = async (person: FixturePerson, query = '') => {
  const { cookie } = await t.signIn(person);
  return t.http.get(`/api/v1/reports/stock${query}`).set('Cookie', cookie);
};

interface Cell {
  id: string;
  name_en: string | null;
}
interface Table {
  key: string;
  rows: Record<string, unknown>[];
  total_rows?: number | null;
  next_cursor: string | null;
}
const table = (body: { breakdowns: Table[] }, key: string): Table => {
  const found = body.breakdowns.find((candidate) => candidate.key === key);
  if (found === undefined) throw new Error(`no breakdown ${key}`);
  return found;
};
const metric = (body: { summary: { key: string; value: number | null }[] }, key: string) =>
  body.summary.find((entry) => entry.key === key)?.value;
const nameOf = (value: unknown): string | null => (value as Cell | null)?.name_en ?? null;
const levelOf = (rows: Record<string, unknown>[], product: string, branch?: string) =>
  rows.find(
    (row) =>
      nameOf(row.product) === product &&
      (branch === undefined || (row.branch as Cell).id === branch),
  );

describe('add-reports-operations · reports-dashboards · Report ⑩ shows stock levels as of now', () => {
  it('Scenario: B3 now — Pomade 12 ok, Hair colour black 2 low, Shampoo 0 low; low 2, negative 0, in transit 2', async () => {
    const res = await get('E002');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      report_key: 'stock',
      period: { from: '2026-10-05', to: '2026-10-05' },
      scope: { level: 'branches', branch_ids: [B3] },
    });
    const levels = table(res.body, 'levels').rows;
    expect(levels).toHaveLength(3);
    expect(levelOf(levels, 'Pomade')).toMatchObject({ quantity: 12, threshold: 3, state: 'ok' });
    expect(levelOf(levels, 'Hair colour black')).toMatchObject({
      quantity: 2,
      threshold: 2,
      state: 'low',
    });
    expect(levelOf(levels, 'Shampoo')).toMatchObject({ quantity: 0, threshold: 2, state: 'low' });
    expect(metric(res.body, 'low_stock_count')).toBe(2);
    expect(metric(res.body, 'negative_count')).toBe(0);
    expect(metric(res.body, 'in_transit_quantity')).toBe(2);
    expect(res.body.summary.map((entry: { key: string }) => entry.key)).toStrictEqual([
      'low_stock_count',
      'negative_count',
      'in_transit_quantity',
      'purchases_amount',
      'usage_quantity',
      'writeoff_quantity',
      'count_difference_quantity',
    ]);
  });

  it('Scenario: Every branch — negative 1 (B1 Pomade −1), low 3 (−1 ≤ 3 is also low)', async () => {
    const res = await get('E001');
    expect(res.status).toBe(200);
    expect(res.body.scope.level).toBe('company');
    expect(metric(res.body, 'negative_count')).toBe(1);
    expect(metric(res.body, 'low_stock_count')).toBe(3);
    expect(levelOf(table(res.body, 'levels').rows, 'Pomade', B1)).toMatchObject({
      quantity: -1,
      state: 'negative',
    });
  });

  it('a transfer line is counted once when both of its branches are read', async () => {
    const both = await get('E001', `?branch_id=${B1}&branch_id=${B3}`);
    expect(metric(both.body, 'in_transit_quantity')).toBe(2);
    const company = await get('E001');
    expect(metric(company.body, 'in_transit_quantity')).toBe(2);
    const receiver = await get('E003');
    expect(receiver.body.scope.branch_ids).toStrictEqual([B1]);
    expect(metric(receiver.body, 'in_transit_quantity')).toBe(2);
  });

  it('levels are as of now whatever the period (OP8 ★)', async () => {
    const res = await get('E002', '?from=2026-09-01&to=2026-09-30');
    expect(levelOf(table(res.body, 'levels').rows, 'Pomade')).toMatchObject({ quantity: 12 });
    expect(metric(res.body, 'low_stock_count')).toBe(2);
    expect(metric(res.body, 'in_transit_quantity')).toBe(2);
  });

  it('the product_id and category_id filters narrow levels, low, negative and in transit', async () => {
    const byProduct = await get('E002', `?product_id=${products.SHAMPOO}`);
    expect(table(byProduct.body, 'levels').rows.map((row) => nameOf(row.product))).toStrictEqual([
      'Shampoo',
    ]);
    expect(metric(byProduct.body, 'low_stock_count')).toBe(1);
    expect(metric(byProduct.body, 'in_transit_quantity')).toBe(2);
    const byCategory = await get('E002', `?category_id=${productCategories.HAIR_COLOUR}`);
    expect(table(byCategory.body, 'levels').rows.map((row) => nameOf(row.product))).toStrictEqual([
      'Hair colour black',
    ]);
    expect(metric(byCategory.body, 'in_transit_quantity')).toBe(0);
    const other = await get('E002', `?product_id=${products.POMADE}`);
    expect(metric(other.body, 'in_transit_quantity')).toBe(0);
  });

  it('StockReport.lowStockCount (the tile function of row 65) equals the report: B3 2, every branch 3', async () => {
    const report = t.app.get(StockReport);
    const runner = t.app.get(TransactionRunner);
    const count = (branch_ids: string[]) =>
      runner.snapshot((db) => report.lowStockCount(db, { scope: { branch_ids } }));
    expect(await count([B3])).toBe(2);
    expect(await count([B1, B2, B3])).toBe(3);
    expect(await count([])).toBe(0);
  });

  it('the scenario ledger agrees with the level rows (the fixture test of design.md "Levels at 6:00 PM")', async () => {
    const rows = await t.prisma.$queryRaw<
      { branch_id: string; product_id: string; level: number; ledger: number }[]
    >`
      SELECT l.branch_id, l.product_id, l.quantity_on_hand::int AS level,
        coalesce((SELECT sum(m.quantity_delta) FROM stock_movements m
          WHERE m.branch_id = l.branch_id AND m.product_id = l.product_id), 0)::int AS ledger
      FROM branch_stock_levels l`;
    expect(rows).toHaveLength(4);
    for (const row of rows)
      expect(row.level, `${row.branch_id}/${row.product_id}`).toBe(row.ledger);
  });
});

describe('add-reports-operations · reports-dashboards · Report ⑩ shows the period’s movements, usage and write-offs', () => {
  const RANGE = '?from=2026-10-01&to=2026-10-05';

  it('Scenario: B3 this month', async () => {
    const res = await get('E002', RANGE);
    expect(res.status).toBe(200);
    const byType = Object.fromEntries(
      table(res.body, 'movements_by_type').rows.map((row) => [row.movement_type, row.quantity]),
    );
    expect(byType).toStrictEqual({ 1: 14, 3: 3, 2: -2, 4: -1, 6: -3, 7: -1, 8: -1 });
    expect(metric(res.body, 'usage_quantity')).toBe(3);
    const usage = table(res.body, 'usage_by_barber').rows.map((row) => [
      nameOf(row.employee),
      row.quantity,
    ]);
    expect(usage).toStrictEqual([
      ['Ko Aung', 2],
      ['Ko Min', 1],
    ]);
    expect(metric(res.body, 'writeoff_quantity')).toBe(2);
    expect(
      table(res.body, 'writeoffs_by_reason')
        .rows.map((row) => [nameOf(row.reason), row.quantity])
        .sort(),
    ).toStrictEqual([
      ['Damaged', 1],
      ['Missing', 1],
    ]);
    expect(metric(res.body, 'count_difference_quantity')).toBe(-1);
  });

  it('counts: the POSTED count with its differences; a count dated outside the period is left out', async () => {
    const res = await get('E002', RANGE);
    const counts = table(res.body, 'counts').rows;
    expect(counts).toHaveLength(1);
    expect(counts[0]).toMatchObject({
      items_count: 3,
      differing_count: 1,
      difference_quantity: -1,
    });
    const before = await get('E002', '?from=2026-10-01&to=2026-10-03');
    expect(table(before.body, 'counts').rows).toHaveLength(0);
    expect(metric(before.body, 'count_difference_quantity')).toBe(0);
  });

  it('Scenario: The movement filter — movement_type=6 leaves USAGE_OUT −3 only', async () => {
    const res = await get('E002', `${RANGE}&movement_type=6`);
    expect(table(res.body, 'movements_by_type').rows).toStrictEqual([
      { movement_type: 6, quantity: -3, movements_count: 3 },
    ]);
    expect(metric(res.body, 'usage_quantity')).toBe(3);
    expect(metric(res.body, 'writeoff_quantity')).toBe(0);
  });

  it('product and category filters narrow the movement members too', async () => {
    const res = await get('E002', `${RANGE}&product_id=${products.SHAMPOO}`);
    expect(metric(res.body, 'usage_quantity')).toBe(2);
    expect(metric(res.body, 'writeoff_quantity')).toBe(0);
  });

  it('a movement outside the period is not counted: P2 (30/Sep) and the 05/Oct movements apart', async () => {
    const res = await get('E002', '?from=2026-10-04&to=2026-10-04');
    const byType = Object.fromEntries(
      table(res.body, 'movements_by_type').rows.map((row) => [row.movement_type, row.quantity]),
    );
    expect(byType).toStrictEqual({ 6: -1, 7: -1 });
  });
});

describe('add-reports-operations · reports-dashboards · Report ⑩ shows purchases by supplier and branch', () => {
  const RANGE = '?from=2026-10-01&to=2026-10-05';

  it('Scenario: B3 this month — 72,000; P2 (dated 30/Sep), the DRAFT and the CANCELLED purchase are not counted', async () => {
    const res = await get('E002', RANGE);
    expect(metric(res.body, 'purchases_amount')).toBe(72_000);
    const purchases = table(res.body, 'purchases').rows;
    expect(purchases).toHaveLength(1);
    expect(purchases[0]).toMatchObject({
      supplier: { name: 'Shwe Hla Trading' },
      branch: { id: B3 },
      lines_count: 2,
      quantity: 14,
      amount: 72_000,
    });
  });

  it('Scenario: Every branch — 102,000 (72,000 + B1 Pomade 5 × 6,000), one row per supplier and branch', async () => {
    const res = await get('E001', RANGE);
    expect(metric(res.body, 'purchases_amount')).toBe(102_000);
    expect(
      table(res.body, 'purchases')
        .rows.map((row) => [(row.branch as Cell).id, row.amount])
        .sort(),
    ).toStrictEqual(
      [
        [B1, 30_000],
        [B3, 72_000],
      ].sort(),
    );
    expect(B2).toBeDefined();
  });

  it('P2 belongs to 30/Sep by its purchase date (owner OP-M5 = A), not to 02/Oct when it was posted', async () => {
    const sep = await get('E002', '?from=2026-09-30&to=2026-09-30');
    expect(metric(sep.body, 'purchases_amount')).toBe(45_000);
    const posted = await get('E002', '?from=2026-10-02&to=2026-10-02');
    expect(metric(posted.body, 'purchases_amount')).toBe(0);
  });
});

describe('add-reports-operations · reports-dashboards · Report ⑩ shows transfers in transit and short or over receipts', () => {
  it('Scenario: B3 this month — T1 sent 4 received 3 short 1 with its reason, T2 in transit', async () => {
    const res = await get('E002', '?from=2026-10-01&to=2026-10-05');
    const transfers = table(res.body, 'transfers').rows;
    expect(transfers).toHaveLength(2);
    expect(transfers.find((row) => nameOf(row.product) === 'Pomade')).toMatchObject({
      from: { id: B1 },
      to: { id: B3 },
      sent_quantity: 4,
      received_quantity: 3,
      short_quantity: 1,
      over_quantity: 0,
      difference_reason: 'Broken in bag',
      in_transit: false,
    });
    expect(transfers.find((row) => nameOf(row.product) === 'Shampoo')).toMatchObject({
      from: { id: B3 },
      to: { id: B1 },
      sent_quantity: 2,
      received_quantity: null,
      short_quantity: null,
      in_transit: true,
    });
  });

  it('a transfer is listed by the day it was sent or received, once per line', async () => {
    const received = await get('E001', '?from=2026-10-03&to=2026-10-03');
    expect(table(received.body, 'transfers').rows).toHaveLength(1);
    const none = await get('E001', '?from=2026-10-04&to=2026-10-04');
    expect(table(none.body, 'transfers').rows).toHaveLength(0);
    const both = await get(
      'E001',
      `?from=2026-10-01&to=2026-10-05&branch_id=${B1}&branch_id=${B3}`,
    );
    expect(table(both.body, 'transfers').rows).toHaveLength(2);
  });
});

describe('add-reports-operations · reports-dashboards · Report ⑩ lists movements', () => {
  const DETAIL = '?from=2026-10-01&to=2026-10-05&detail=movements';

  it('Scenario: Paged movements — 10 rows, T2’s TRANSFER_OUT −2 Shampoo first, then the cursor page', async () => {
    const first = await get('E002', `${DETAIL}&limit=5`);
    expect(first.status).toBe(200);
    expect(first.body.detail).toMatchObject({ key: 'movements', total_rows: 10 });
    expect(first.body.detail.rows).toHaveLength(5);
    expect(first.body.detail.rows[0]).toMatchObject({
      movement_type: 2,
      quantity: -2,
      product: { name_en: 'Shampoo' },
      branch: { id: B3 },
    });
    expect(first.body.detail.next_cursor).not.toBeNull();
    const second = await get(
      'E002',
      `${DETAIL}&limit=5&cursor=${encodeURIComponent(first.body.detail.next_cursor)}`,
    );
    expect(second.body.detail.rows).toHaveLength(5);
    expect(second.body.detail.next_cursor).toBeNull();
    const keys = [...first.body.detail.rows, ...second.body.detail.rows].map(
      (row: Record<string, unknown>) =>
        `${String(row.occurred_at)}|${String(row.movement_type)}|${nameOf(row.product)}|${(row.branch as Cell).id}`,
    );
    expect(new Set(keys).size).toBe(10);
  });

  it('the reference labels: the receipt of S5, the route of a transfer, the reason of an adjustment', async () => {
    const res = await get('E002', `${DETAIL}&limit=100`);
    const rows = res.body.detail.rows as Record<string, unknown>[];
    expect(rows).toHaveLength(10);
    const saleOut = rows.find((row) => row.movement_type === 4);
    expect(saleOut?.reference).toBe('B3-2026-OCT-00005');
    expect(rows.find((row) => row.movement_type === 3)?.reference).toBe('B1 → B3');
    expect(nameOf(rows.find((row) => row.movement_type === 8)?.reason)).toBe('Damaged');
    expect(nameOf(rows.find((row) => row.movement_type === 7)?.reason)).toBe('Missing');
    expect(nameOf(rows.find((row) => row.movement_type === 8)?.recorded_by)).toBe('Ma Hnin');
  });

  it('sorts: occurred_at ascending starts with the purchase of 01/Oct; an unknown sort is 400', async () => {
    const asc = await get('E002', `${DETAIL}&sort=occurred_at&limit=2`);
    expect(asc.body.detail.rows[0]).toMatchObject({ movement_type: 1 });
    for (const sort of ['-quantity', 'quantity', 'product']) {
      const res = await get('E002', `${DETAIL}&sort=${sort}`);
      expect([res.status, res.body.code], sort).toStrictEqual([400, 'validation']);
    }
  });

  it('no row carries a phone number, a price or a pay member', async () => {
    const res = await get('E001', `${DETAIL}&limit=100`);
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(/phone|\+95|salary|commission|unit_cost/i);
    expect(res.body.detail.columns.map((column: { key: string }) => column.key)).toStrictEqual([
      'occurred_at',
      'branch',
      'product',
      'movement_type',
      'quantity',
      'reference',
      'reason',
      'recorded_by',
    ]);
  });

  it('a request without `detail` answers detail null', async () => {
    const res = await get('E002', '?from=2026-10-01&to=2026-10-05');
    expect(res.body.detail).toBeNull();
  });
});

describe('add-reports-operations · reports-dashboards · Report ⑩ — contract and cost (P8.RPT.11 · CG-DB-09)', () => {
  it('compare is refused with 400 validation and a future `to` with 422 date_in_future', async () => {
    const compare = await get('E002', '?compare=true');
    expect([compare.status, compare.body.code]).toStrictEqual([400, 'validation']);
    const future = await get('E002', '?from=2026-10-01&to=2026-10-06');
    expect([future.status, future.body.code]).toStrictEqual([422, 'date_in_future']);
  });

  it('a Barber (no code) is 403 forbidden; Ma Hnin may not name B1 (403 out_of_scope)', async () => {
    const barber = await get('E004');
    expect([barber.status, barber.body.code]).toStrictEqual([403, 'forbidden']);
    const other = await get('E002', `?branch_id=${B1}`);
    expect([other.status, other.body.code]).toStrictEqual([403, 'out_of_scope']);
  });

  it('the catalogue lists ⑩ as number 10 on Today with the movements detail', async () => {
    const { cookie } = await t.signIn('E002');
    const res = await t.http.get('/api/v1/reports').set('Cookie', cookie);
    expect(res.body.items.find((item: { key: string }) => item.key === 'stock')).toStrictEqual({
      key: 'stock',
      number: 10,
      path: '/reports/stock',
      code: 'report_stock.view',
      level: 'branch',
      default_preset: 'today',
      filters: ['product_id', 'category_id', 'movement_type'],
      details: ['movements'],
      export_allowed: false,
    });
  });

  // The statements of the report itself (levels, transit, movements, usage, write-offs, purchases, transfers, counts +
  // the detail page's two: rows and count); the receipt and RF numbers of a page that holds a sale or a refund are one more read of
  // the sales port, outside the filter below.
  it('issues the same statements whatever the data: B3 and the company, with and without a detail page', async () => {
    const run = async (person: FixturePerson, query: string) => {
      const { cookie } = await t.signIn(person);
      const sent = await statementsOf(() =>
        t.http.get(`/api/v1/reports/stock${query}`).set('Cookie', cookie),
      );
      return sent.filter((sql) => /stock_|purchase|branch_stock/.test(sql)).length;
    };
    const small = await run('E002', '?from=2026-10-01&to=2026-10-05&detail=movements&limit=1');
    const large = await run('E001', '?from=2026-09-01&to=2026-10-05&detail=movements&limit=100');
    const empty = await run('E002', '?from=2026-01-01&to=2026-01-02&detail=movements');
    expect(small).toBeGreaterThan(8);
    expect(large).toBe(small);
    expect(empty).toBe(small);
    const noDetail = await run('E002', '?from=2026-10-01&to=2026-10-05');
    expect(noDetail).toBe(small - 2);
  });
});
