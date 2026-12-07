import { type Mmk, moneyToWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { SalesRevenue } from '../src/modules/sales/index.js';
import { mmt, reportSale, seedSalesScenario } from './builders/report-scenario.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { statementsOf } from './helpers/statements.js';

// add-reports-sales tasks 3.1 – 3.7 (tests first — money and date rules) — spec "Report ① sums sales through the one
// sales read of the P&L", "Reports count FINISHED sales by business date and refunds on the refund date", "Service
// visits and the average per visit", "Report ①'s line filters narrow the line amounts", "Report ① groups by
// period, branch, category, service or product", "Report ① lists each sale with its flags", "Compare adds the
// previous period of the same length" and "No customer phone, name or commission figure in any report row"
// (P8.RPT.02 · P8-RULE-15 ① · D-KPI-01 / 02 · owner F6 · RS-M1 = A · RS-M2 = A). Monday 05/Oct/2026 6:00 PM MMT; the
// scenario rows of design.md; Ma Hnin is Manager (B3), U Kyaw Zin Admin, Ko Aung a Barber.
const { B1, B3 } = FIXTURE_IDS.branches;
const { services, products, serviceCategories, productCategories } = FIXTURE_IDS;
const now = new Date('2026-10-05T18:00:00+06:30');

interface Cell {
  id: string;
  name_mm: string;
  name_en: string | null;
}
type Row = Record<string, unknown>;
interface Table {
  key: string;
  columns: { key: string; type: string; label_key: string }[];
  rows: Row[];
  totals: Record<string, unknown> | null;
  next_cursor: string | null;
  total_rows: number | null;
}
interface Result {
  report_key: string;
  period: { from: string; to: string };
  scope: { level: string; branch_ids: string[] };
  filters: Record<string, unknown>;
  summary: {
    key: string;
    value: number | null;
    unit: string;
    comparison: {
      previous_value: number | null;
      change_percent: number | null;
      previous_from: string;
      previous_to: string;
    } | null;
  }[];
  breakdowns: Table[];
  detail: Table | null;
  flags: { code: string; count: number }[];
  notes: unknown[];
  generated_at: string;
}

let t: SeededApp;

const call = async (person: 'E001' | 'E002' | 'E004', query: string, app: SeededApp = t) => {
  const { cookie } = await app.signIn(person);
  return app.http.get(`/api/v1/reports/sales${query}`).set('Cookie', cookie);
};
const get = async (person: 'E001' | 'E002', query: string, app: SeededApp = t) => {
  const res = await call(person, query, app);
  if (res.status !== 200)
    throw new Error(`${query} answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body as Result;
};
const metric = (res: Result, key: string): number | null | undefined =>
  res.summary.find((item) => item.key === key)?.value;
const table = (res: Result, key: string): Table => {
  const found = res.breakdowns.find((item) => item.key === key);
  if (found === undefined) throw new Error(`no breakdown ${key}`);
  return found;
};
const rowOf = (tbl: Table, key: string, value: string): Row | undefined =>
  tbl.rows.find((row) => {
    const cell = row[key];
    return typeof cell === 'object' && cell !== null ? (cell as Cell).id === value : cell === value;
  });

beforeAll(async () => {
  t = await seededApp(now);
  await seedSalesScenario(t.prisma);
}, 60_000);
afterAll(() => t.close());

describe('add-reports-sales · reports-dashboards · Report ① sums sales through the one sales read of the P&L', () => {
  it('Scenario: B3 on 05/Oct — 35,000 services, 12,000 products, 1,000 discount, −8,000 refunds, 39,000 net, 4 sales', async () => {
    const res = await call('E002', '?from=2026-10-05&to=2026-10-05');
    expect(res.status).toBe(200);
    const body = res.body as Result;
    expect(body.report_key).toBe('sales');
    expect(body.scope).toStrictEqual({ level: 'branches', branch_ids: [B3] });
    expect(body.generated_at).toBe('2026-10-05T18:00:00+06:30');
    expect(body.summary.map((item) => item.key)).toStrictEqual([
      'net_sales_amount',
      'services_amount',
      'products_amount',
      'transport_amount',
      'service_charge_amount',
      'tax_amount',
      'discount_amount',
      'refunds_amount',
      'finished_sales_count',
      'service_visits_count',
      'avg_per_visit_amount',
    ]);
    expect(Object.fromEntries(body.summary.map((item) => [item.key, item.value]))).toStrictEqual({
      net_sales_amount: 39_000,
      services_amount: 35_000,
      products_amount: 12_000,
      transport_amount: 0,
      service_charge_amount: 0,
      tax_amount: 0,
      discount_amount: 1_000,
      refunds_amount: -8_000,
      finished_sales_count: 4,
      service_visits_count: 3,
      avg_per_visit_amount: 9_000,
    });
    expect(body.summary.find((item) => item.key === 'finished_sales_count')?.unit).toBe('count');
    expect(body.summary.find((item) => item.key === 'net_sales_amount')?.unit).toBe('money');
    expect(body.summary.every((item) => item.comparison === null)).toBe(true);
  });

  it('Scenario: every branch on 05/Oct — services 41,000, net 45,000, 4 visits, average 8,250', async () => {
    const body = await get('E001', '?from=2026-10-05&to=2026-10-05');
    expect(body.scope.level).toBe('company');
    expect(metric(body, 'services_amount')).toBe(41_000);
    expect(metric(body, 'net_sales_amount')).toBe(45_000);
    expect(metric(body, 'finished_sales_count')).toBe(5);
    expect(metric(body, 'service_visits_count')).toBe(4);
    expect(metric(body, 'avg_per_visit_amount')).toBe(8_250);
  });

  it('Scenario: a refund lands on its own date — 04/Oct has 8,000 net and no refund; 05/Oct has −8,000', async () => {
    const before = await get('E002', '?from=2026-10-04&to=2026-10-04');
    expect(metric(before, 'net_sales_amount')).toBe(8_000);
    expect(metric(before, 'refunds_amount')).toBe(0);
    const after = await get('E002', '?from=2026-10-05&to=2026-10-05');
    expect(metric(after, 'refunds_amount')).toBe(-8_000);
  });

  it('Scenario: OPEN sale O1 and cancelled X1 add nothing and are in no detail row', async () => {
    const body = await get('E002', '?from=2026-10-05&to=2026-10-05&detail=sales');
    expect(metric(body, 'finished_sales_count')).toBe(4);
    expect(body.detail?.rows.map((row) => row.receipt_number)).not.toContain('B3-OPEN');
    expect(body.detail?.total_rows).toBe(4);
  });

  it('Scenario: default period — This month to today (01/Oct – 05/Oct) is 47,000 for B3', async () => {
    const body = await get('E002', '');
    expect(body.period).toStrictEqual({ from: '2026-10-01', to: '2026-10-05' });
    expect(metric(body, 'net_sales_amount')).toBe(47_000);
  });

  it('Scenario: ① equals the P&L sales line — 53,000 for October to date, company', async () => {
    const body = await get('E001', '?from=2026-10-01&to=2026-10-05');
    expect(metric(body, 'net_sales_amount')).toBe(53_000);
    const runner = t.app.get(TransactionRunner);
    const revenue = t.app.get(SalesRevenue);
    const [october] = await runner.run((tx) =>
      revenue.byMonth(tx, { scope: 'all', from_month: '2026-10', to_month: '2026-10' }),
    );
    // The P&L reads `SalesRevenue.byMonth`: one sum of sales (ADR-015 decision 3 · risk R1).
    expect(moneyToWire(october?.sales_net_amount ?? (0n as Mmk))).toBe(53_000);
    expect(moneyToWire(october?.sales_net_amount ?? (0n as Mmk))).toBe(
      metric(body, 'net_sales_amount'),
    );
  });

  it('Scenario: Barber has no report; a Manager cannot ask for B1', async () => {
    const barber = await call('E004', '?from=2026-10-05&to=2026-10-05');
    expect(barber.status).toBe(403);
    expect(barber.body).toMatchObject({
      code: 'forbidden',
      context: { required: 'report_sales.view' },
    });
    const other = await call('E002', `?from=2026-10-05&to=2026-10-05&branch_id=${B1}`);
    expect(other.status).toBe(403);
    expect(other.body).toMatchObject({ code: 'out_of_scope' });
  });

  it('the catalogue lists ① with its filters and detail', async () => {
    const { cookie } = await t.signIn('E002');
    const res = await t.http.get('/api/v1/reports').set('Cookie', cookie);
    const item = (res.body as { items: Row[] }).items.find((entry) => entry.key === 'sales');
    expect(item).toStrictEqual({
      key: 'sales',
      number: 1,
      path: '/reports/sales',
      code: 'report_sales.view',
      level: 'branch',
      default_preset: 'this_month',
      filters: ['category_id', 'service_id', 'product_id', 'line_type', 'group_by'],
      details: ['sales'],
      export_allowed: false,
    });
  });
});

describe('add-reports-sales · reports-dashboards · Report ① groups by period, branch, category, service or product', () => {
  it('Scenario: by day (the default) — 04/Oct 8,000, 05/Oct 39,000, totals 47,000', async () => {
    const body = await get('E002', '?from=2026-10-04&to=2026-10-05');
    const days = table(body, 'by_day');
    expect(days.rows.map((row) => [row.business_date, row.net_sales_amount])).toStrictEqual([
      ['2026-10-04', 8_000],
      ['2026-10-05', 39_000],
    ]);
    expect(rowOf(days, 'business_date', '2026-10-05')).toMatchObject({
      services_amount: 35_000,
      products_amount: 12_000,
      discount_amount: 1_000,
      refunds_amount: -8_000,
      finished_sales_count: 4,
      service_visits_count: 3,
    });
    expect(days.totals).toMatchObject({ net_sales_amount: 47_000 });
    expect(days.columns.find((column) => column.key === 'net_sales_amount')?.label_key).toBe(
      'report.sales.net_sales_amount',
    );
  });

  it('Scenario: by branch — B1 6,000 and B3 39,000, no B2 row', async () => {
    const body = await get('E001', '?from=2026-10-05&to=2026-10-05&group_by=branch');
    const branches = table(body, 'by_branch');
    expect(
      branches.rows.map((row) => [(row.branch as Cell).id, row.net_sales_amount]),
    ).toStrictEqual(
      expect.arrayContaining([
        [B1, 6_000],
        [B3, 39_000],
      ]),
    );
    expect(branches.rows).toHaveLength(2);
    expect(branches.totals).toMatchObject({ net_sales_amount: 45_000 });
  });

  it('Scenario: a week cut by the period — 2026-09-28 holds 01 – 04/Oct (8,000), 2026-10-05 holds 05/Oct (39,000)', async () => {
    const body = await get('E002', '?from=2026-10-01&to=2026-10-05&group_by=week');
    const weeks = table(body, 'by_week');
    expect(weeks.rows.map((row) => [row.week_start, row.net_sales_amount])).toStrictEqual([
      ['2026-09-28', 8_000],
      ['2026-10-05', 39_000],
    ]);
    expect(weeks.totals).toMatchObject({ net_sales_amount: 47_000 });
  });

  it('Scenario: by month — 2026-10 holds 47,000', async () => {
    const body = await get('E002', '?from=2026-10-01&to=2026-10-05&group_by=month');
    expect(
      table(body, 'by_month').rows.map((row) => [row.month, row.net_sales_amount]),
    ).toStrictEqual([['2026-10', 47_000]]);
  });

  it('Scenario: by service — Haircut 27,000 − 8,000 = 19,000, Shave 6,000, Hair wash 2,000', async () => {
    const body = await get('E002', '?from=2026-10-05&to=2026-10-05&group_by=service');
    const rows = table(body, 'by_service');
    expect(rowOf(rows, 'service', services.HAIRCUT)).toMatchObject({
      services_amount: 27_000,
      refunds_amount: -8_000,
      net_sales_amount: 19_000,
      discount_amount: 1_000,
    });
    expect(rowOf(rows, 'service', services.SHAVE)).toMatchObject({ net_sales_amount: 6_000 });
    expect(rowOf(rows, 'service', services.HAIR_WASH)).toMatchObject({ net_sales_amount: 2_000 });
    expect(rows.rows).toHaveLength(3);
    expect(rows.totals).toMatchObject({ services_amount: 35_000, net_sales_amount: 27_000 });
  });

  it('Scenario: by category and by product — Pomade 12,000 under its product category', async () => {
    const category = table(
      await get('E002', '?from=2026-10-05&to=2026-10-05&group_by=category'),
      'by_category',
    );
    expect(rowOf(category, 'category', serviceCategories.SERVICES)).toMatchObject({
      services_amount: 35_000,
      net_sales_amount: 27_000,
    });
    expect(rowOf(category, 'category', productCategories.STYLING)).toMatchObject({
      products_amount: 12_000,
      net_sales_amount: 12_000,
    });
    const product = table(
      await get('E002', '?from=2026-10-05&to=2026-10-05&group_by=product'),
      'by_product',
    );
    expect(
      product.rows.map((row) => [(row.product as Cell).id, row.net_sales_amount]),
    ).toStrictEqual([[products.POMADE, 12_000]]);
  });

  it('every grouping has totals equal to the summary for the members it carries (one sum of sales)', async () => {
    for (const group of ['day', 'week', 'month', 'branch']) {
      const body = await get('E001', `?from=2026-10-01&to=2026-10-05&group_by=${group}`);
      const totals = table(body, `by_${group}`).totals ?? {};
      for (const key of [
        'net_sales_amount',
        'services_amount',
        'products_amount',
        'transport_amount',
        'service_charge_amount',
        'tax_amount',
        'discount_amount',
        'refunds_amount',
        'finished_sales_count',
        'service_visits_count',
      ]) {
        expect(totals[key], `${group} ${key}`).toBe(metric(body, key));
      }
    }
  });
});

describe("add-reports-sales · reports-dashboards · Report ①'s line filters narrow the line amounts (owner RS-M2 = A)", () => {
  it('Scenario: services only — 35,000 services, 1,000 discount, −8,000 refunds, 27,000 net, no charges, 3 sales', async () => {
    const body = await get('E002', '?from=2026-10-05&to=2026-10-05&line_type=1');
    expect(Object.fromEntries(body.summary.map((item) => [item.key, item.value]))).toStrictEqual({
      net_sales_amount: 27_000,
      services_amount: 35_000,
      products_amount: 0,
      transport_amount: 0,
      service_charge_amount: null,
      tax_amount: null,
      discount_amount: 1_000,
      refunds_amount: -8_000,
      finished_sales_count: 3,
      service_visits_count: 3,
      avg_per_visit_amount: 9_000,
    });
    expect(body.filters).toStrictEqual({ line_type: [1] });
  });

  it('Scenario: one product — 12,000, 1 sale, no visit and no average', async () => {
    const body = await get('E002', `?from=2026-10-05&to=2026-10-05&product_id=${products.POMADE}`);
    expect(metric(body, 'products_amount')).toBe(12_000);
    expect(metric(body, 'net_sales_amount')).toBe(12_000);
    expect(metric(body, 'finished_sales_count')).toBe(1);
    expect(metric(body, 'service_visits_count')).toBe(0);
    expect(metric(body, 'avg_per_visit_amount')).toBeNull();
    expect(metric(body, 'service_charge_amount')).toBeNull();
  });

  it('Scenario: without a filter the sale-level amounts are numbers', async () => {
    const body = await get('E002', '?from=2026-10-05&to=2026-10-05');
    expect(metric(body, 'service_charge_amount')).toBe(0);
    expect(metric(body, 'tax_amount')).toBe(0);
  });

  it('filters combine: a service and a type narrow together, a service and a product share no line', async () => {
    const both = await get(
      'E002',
      `?from=2026-10-05&to=2026-10-05&line_type=1&service_id=${services.SHAVE}`,
    );
    expect(metric(both, 'services_amount')).toBe(6_000);
    expect(metric(both, 'finished_sales_count')).toBe(2);
    expect(metric(both, 'refunds_amount')).toBe(0);
    const none = await get(
      'E002',
      `?from=2026-10-05&to=2026-10-05&service_id=${services.SHAVE}&product_id=${products.POMADE}`,
    );
    expect(metric(none, 'net_sales_amount')).toBe(0);
    expect(metric(none, 'finished_sales_count')).toBe(0);
    const category = await get(
      'E002',
      `?from=2026-10-05&to=2026-10-05&category_id=${productCategories.STYLING}`,
    );
    expect(metric(category, 'net_sales_amount')).toBe(12_000);
  });

  it('the breakdowns and the detail use the same matching lines', async () => {
    const body = await get(
      'E002',
      `?from=2026-10-05&to=2026-10-05&product_id=${products.POMADE}&group_by=day&detail=sales`,
    );
    expect(table(body, 'by_day').rows).toHaveLength(1);
    expect(table(body, 'by_day').totals).toMatchObject({
      net_sales_amount: 12_000,
      service_charge_amount: null,
      tax_amount: null,
    });
    expect(body.detail?.rows.map((row) => row.receipt_number)).toStrictEqual(['B3-2026-OCT-00005']);
    expect(body.detail?.rows[0]).toMatchObject({ total: 12_000, service_charge: null, tax: null });
    const byService = await get(
      'E002',
      '?from=2026-10-05&to=2026-10-05&line_type=2&group_by=service',
    );
    expect(table(byService, 'by_service').rows).toHaveLength(0);
  });
});

describe('add-reports-sales · reports-dashboards · Service visits and the average per visit (owner RS-M1 = A)', () => {
  it('Scenario: no visit — 02/Oct has no visit and no average', async () => {
    const body = await get('E002', '?from=2026-10-02&to=2026-10-02');
    expect(metric(body, 'service_visits_count')).toBe(0);
    expect(metric(body, 'avg_per_visit_amount')).toBeNull();
    expect(metric(body, 'net_sales_amount')).toBe(0);
  });

  describe('a quotient that is not a whole kyat (06/Oct)', () => {
    let a: SeededApp;
    beforeAll(async () => {
      a = await seededApp(new Date('2026-10-06T18:00:00+06:30'));
      await seedSalesScenario(a.prisma);
      const three = [
        { name: 'Hair colour', price: 30_000, service: 'HAIR_COLOUR' as const },
        { name: 'Haircut', price: 10_000, service: 'HAIRCUT' as const },
        { name: 'Haircut', price: 10_000, service: 'HAIRCUT' as const },
      ];
      for (const [index, line] of three.entries()) {
        await reportSale(a.prisma, {
          receipt: `B3-2026-OCT-0000${6 + index}`,
          branch: B3,
          at: mmt('2026-10-06', `1${index}:00`),
          customer: null,
          visit: { performer: 'E004', startedAt: mmt('2026-10-06', `1${index}:00`) },
          lines: [{ ...line, by: 'E004' }],
          payments: [{ method: 'CASH', amount: line.price, by: 'E004' }],
        });
      }
    }, 90_000);
    afterAll(() => a.close());

    it('Scenario: three visits of 30,000, 10,000 and 10,000 — 50,000 ÷ 3 = 16,667 (half-up)', async () => {
      const body = await get('E002', '?from=2026-10-06&to=2026-10-06', a);
      expect(metric(body, 'service_visits_count')).toBe(3);
      expect(metric(body, 'avg_per_visit_amount')).toBe(16_667);
    });
  });
});

describe('add-reports-sales · reports-dashboards · Report ① lists each sale with its flags', () => {
  it('Scenario: labels and paging — limit 2 of the 5 sales of the company on 05/Oct', async () => {
    const body = await get('E001', '?from=2026-10-05&to=2026-10-05&detail=sales&limit=2');
    expect(body.detail?.rows).toHaveLength(2);
    expect(body.detail?.next_cursor).not.toBeNull();
    expect(body.detail?.total_rows).toBe(5);
    expect(body.detail?.columns.find((column) => column.key === 'total')?.label_key).toBe(
      'report.sales.total',
    );
    expect(body.detail?.columns.map((column) => column.key)).toStrictEqual([
      'receipt_number',
      'business_date',
      'branch',
      'kind',
      'performers',
      'identified',
      'discount',
      'service_charge',
      'tax',
      'total',
      'refunded',
      'flags',
    ]);
    const cursor = encodeURIComponent(body.detail?.next_cursor ?? '');
    const second = await get(
      'E001',
      `?from=2026-10-05&to=2026-10-05&detail=sales&limit=2&cursor=${cursor}`,
    );
    // Newest finish first: S5 14:00, S3 13:30 | S4 13:00, S6 12:00 | S2 10:42.
    expect(body.detail?.rows.map((row) => row.receipt_number)).toStrictEqual([
      'B3-2026-OCT-00005',
      'B3-2026-OCT-00004',
    ]);
    expect(second.detail?.rows.map((row) => row.receipt_number)).toStrictEqual([
      'B3-2026-OCT-00003',
      'B1-2026-OCT-00001',
    ]);
  });

  it('sorts by total and refuses an unknown sort key, a limit above 100 and a detail of another report', async () => {
    const top = await get(
      'E001',
      '?from=2026-10-05&to=2026-10-05&detail=sales&sort=-total&limit=1',
    );
    expect(top.detail?.rows[0]).toMatchObject({
      receipt_number: 'B3-2026-OCT-00002',
      total: 15_000,
    });
    for (const query of [
      '&detail=sales&sort=customer_phone',
      '&detail=sales&limit=101',
      '&detail=visits',
    ]) {
      const res = await call('E001', `?from=2026-10-05&to=2026-10-05${query}`);
      expect(res.status, query).toBe(400);
      expect(res.body).toMatchObject({ code: 'validation' });
    }
  });

  it('the rows: kind, effective performers, identified, amounts, refunded and flags', async () => {
    const body = await get('E001', '?from=2026-10-04&to=2026-10-05&detail=sales&limit=100');
    const byReceipt = new Map(body.detail?.rows.map((row) => [String(row.receipt_number), row]));
    const s2 = byReceipt.get('B3-2026-OCT-00002');
    expect(s2).toMatchObject({
      kind: 'service',
      identified: true,
      discount: 0,
      service_charge: 0,
      tax: 0,
      total: 15_000,
      refunded: 0,
      business_date: '2026-10-05',
      flags: [],
    });
    expect((s2?.performers as Cell[]).map((cell) => cell.id)).toStrictEqual([
      FIXTURE_IDS.employees.E004,
    ]);
    expect((s2?.branch as Cell).id).toBe(B3);
    expect(byReceipt.get('B3-2026-OCT-00003')).toMatchObject({
      discount: 1_000,
      total: 9_000,
      flags: ['proxy_recorded'],
    });
    expect(byReceipt.get('B3-2026-OCT-00004')).toMatchObject({
      identified: false,
      flags: ['late_entry'],
    });
    expect(byReceipt.get('B3-2026-OCT-00005')).toMatchObject({
      kind: 'product_only',
      performers: [],
    });
    // S1 (04/Oct) was refunded in full by F1.
    expect(byReceipt.get('B3-2026-OCT-00001')).toMatchObject({ total: 8_000, refunded: 8_000 });
    expect(body.detail?.totals).toMatchObject({ discount: 1_000 });
  });

  it('Scenario: flags on 05/Oct — late entry 1 (S3), proxy recorded 1 (S4), no price override or difference sale', async () => {
    const body = await get('E002', '?from=2026-10-05&to=2026-10-05');
    const count = (code: string) => body.flags.find((flag) => flag.code === code)?.count ?? 0;
    expect(count('late_entry')).toBe(1);
    expect(count('proxy_recorded')).toBe(1);
    expect(count('price_overridden')).toBe(0);
    expect(count('difference_sales')).toBe(0);
  });

  it('Scenario: sales detail without customer data — no phone, no name, only identified', async () => {
    const body = await call('E001', '?from=2026-10-05&to=2026-10-05&detail=sales&limit=100');
    const text = JSON.stringify(body.body);
    expect(text).not.toContain('+95977123456');
    expect(text).not.toContain('Ma Su');
    expect(text).not.toContain('commission');
  });
});

describe('add-reports-sales · reports-dashboards · Compare adds the previous period of the same length', () => {
  it('Scenario: today against yesterday — 39,000 against 8,000 is +387.5 %', async () => {
    const body = await get('E002', '?from=2026-10-05&to=2026-10-05&compare=true');
    const net = body.summary.find((item) => item.key === 'net_sales_amount');
    expect(net?.comparison).toStrictEqual({
      previous_value: 8_000,
      change_percent: 387.5,
      previous_from: '2026-10-04',
      previous_to: '2026-10-04',
    });
    expect(
      body.summary.find((item) => item.key === 'service_visits_count')?.comparison?.change_percent,
    ).toBe(200);
    expect(
      body.summary.find((item) => item.key === 'avg_per_visit_amount')?.comparison?.change_percent,
    ).toBe(12.5);
    // No previous service charge (0): nothing to compare with.
    expect(
      body.summary.find((item) => item.key === 'service_charge_amount')?.comparison?.change_percent,
    ).toBeNull();
  });

  it('Scenario: nothing to compare with — previous 02 – 03/Oct has no sales, the change is null', async () => {
    const body = await get('E002', '?from=2026-10-04&to=2026-10-05&compare=true');
    const net = body.summary.find((item) => item.key === 'net_sales_amount');
    expect(net?.comparison).toMatchObject({
      previous_value: 0,
      change_percent: null,
      previous_from: '2026-10-02',
      previous_to: '2026-10-03',
    });
  });

  it('exports SalesReport.summary for the dashboard tiles (#65)', async () => {
    const { SalesReport } = await import('../src/modules/sales/index.js');
    const runner = t.app.get(TransactionRunner);
    const report = t.app.get(SalesReport);
    const metrics = await runner.run((tx) =>
      report.summary(tx, {
        scope: { level: 'branches', branch_ids: [B3] },
        from: '2026-10-05',
        to: '2026-10-05',
      }),
    );
    expect(metrics.find((item) => item.key === 'net_sales_amount')?.value).toBe(39_000);
  });
});

describe('add-reports-sales · reports-dashboards · Report ① reads a fixed number of statements (CG-DB-09)', () => {
  it('sends the same statements for a day at one branch and for the month at the company', async () => {
    const run = async (person: 'E001' | 'E002', query: string): Promise<string[]> => {
      const { cookie } = await t.signIn(person);
      return statementsOf(() => t.http.get(`/api/v1/reports/sales${query}`).set('Cookie', cookie));
    };
    const reads = (sent: string[]) =>
      sent.filter((sql) => /sale_items|FROM sales|FROM refunds|refund_items/.test(sql));
    const day = await run(
      'E002',
      '?from=2026-10-05&to=2026-10-05&compare=true&detail=sales&group_by=service',
    );
    const month = await run(
      'E001',
      '?from=2026-10-01&to=2026-10-05&compare=true&detail=sales&group_by=service',
    );
    expect(reads(day).length).toBeGreaterThan(0);
    expect(reads(day)).toHaveLength(reads(month).length);
  });
});
