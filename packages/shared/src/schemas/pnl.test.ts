import { describe, expect, it } from 'vitest';

import { pnlQuerySchema, pnlReportSchema, pnlTrendQuerySchema, pnlTrendSchema } from './pnl.js';

// add-pnl task 1.4 — the P&L queries at each bound (P7.PNL.01 / 02 · OpenAPI Part 7 `month` pattern · design D7) and
// the response DTOs against the figures of the spec Purpose (CG-TEST-02).
const ID = '3f9a2c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b';
const ids = (n: number) =>
  Array.from({ length: n }, (_, i) => `3f9a2c1e-5b7d-4e8f-9a0b-${String(i).padStart(12, '0')}`);

describe('PnlQuery', () => {
  it.each([
    ['2026-00', false],
    ['2026-01', true],
    ['2026-12', true],
    ['2026-13', false],
    ['2026-1', false],
    ['26-10', false],
    ['2026-10-01', false],
    ['', false],
  ])('month %s → accepted %s', (month, ok) => {
    expect(pnlQuerySchema.safeParse({ month }).success).toBe(ok);
  });

  it('a missing month is refused', () => {
    expect(pnlQuerySchema.safeParse({}).success).toBe(false);
  });

  it('no branch_id is the company P&L; one value is a list of one', () => {
    expect(pnlQuerySchema.parse({ month: '2026-10' }).branch_id).toBeUndefined();
    expect(pnlQuerySchema.parse({ month: '2026-10', branch_id: ID }).branch_id).toStrictEqual([ID]);
  });

  it.each([
    [50, true],
    [51, false],
  ])('%s branch ids → accepted %s', (count, ok) => {
    expect(pnlQuerySchema.safeParse({ month: '2026-10', branch_id: ids(count) }).success).toBe(ok);
  });

  it('refuses an id that is not a uuid', () => {
    expect(pnlQuerySchema.safeParse({ month: '2026-10', branch_id: ['B3'] }).success).toBe(false);
    expect(pnlQuerySchema.safeParse({ month: '2026-10', branch_id: [ID, 'x'] }).success).toBe(
      false,
    );
  });
});

describe('PnlTrendQuery', () => {
  it('needs both months, each in YYYY-MM', () => {
    const base = { from_month: '2026-09', to_month: '2026-10' };
    expect(pnlTrendQuerySchema.safeParse(base).success).toBe(true);
    expect(pnlTrendQuerySchema.safeParse({ to_month: '2026-10' }).success).toBe(false);
    expect(pnlTrendQuerySchema.safeParse({ ...base, from_month: '2026-00' }).success).toBe(false);
    expect(pnlTrendQuerySchema.safeParse({ ...base, to_month: '2026-13' }).success).toBe(false);
  });

  it('takes the same repeatable branch_id as the month query', () => {
    const query = { from_month: '2026-09', to_month: '2026-10' };
    expect(pnlTrendQuerySchema.safeParse({ ...query, branch_id: ids(50) }).success).toBe(true);
    expect(pnlTrendQuerySchema.safeParse({ ...query, branch_id: ids(51) }).success).toBe(false);
  });
});

const report = {
  month: '2026-10',
  from: '2026-10-01',
  to: '2026-10-31',
  scope: { level: 'branches', branch_ids: [ID] },
  revenue: {
    services_amount: 44_000,
    products_amount: 0,
    transport_amount: 0,
    service_charge_amount: 0,
    refunds_amount: -8_000,
    sales_net_amount: 36_000,
    manual_incomes: [],
    manual_incomes_amount: 0,
    total_amount: 36_000,
  },
  expenses: [
    {
      category: { id: ID, name_mm: 'Unreturned withdrawals', name_en: null, system_code: null },
      system_code: null,
      amount: -50_000,
      salary_detail_available: false,
      rows: [
        {
          kind: 'returned',
          label: null,
          original_date: '2026-09-20',
          original_amount: 50_000,
          amount: -50_000,
        },
      ],
      drilldown: null,
    },
  ],
  expenses_total_amount: -44_000,
  net_amount: 80_000,
  notes: [{ code: 'reversals_included', params: { amount: 50_000 } }],
  completeness: {
    days_not_closed: 1,
    payroll_finalized: false,
    pending_expenses: 1,
    pending_incomes: 1,
    outstanding_must_return_amount: 30_000,
  },
  generated_at: '2026-10-05T20:00:00+06:30',
};

describe('PnlReport', () => {
  it('accepts the October B3 answer with a negative expense total and a returned row', () => {
    expect(pnlReportSchema.safeParse(report).success).toBe(true);
  });

  it('refuses a refunds amount above 0, a negative revenue member and a float', () => {
    const revenue = { ...report.revenue };
    expect(
      pnlReportSchema.safeParse({ ...report, revenue: { ...revenue, refunds_amount: 1 } }).success,
    ).toBe(false);
    expect(
      pnlReportSchema.safeParse({ ...report, revenue: { ...revenue, services_amount: -1 } })
        .success,
    ).toBe(false);
    expect(pnlReportSchema.safeParse({ ...report, net_amount: 1.5 }).success).toBe(false);
  });

  it('refuses a member the contract does not name', () => {
    expect(pnlReportSchema.safeParse({ ...report, tax_amount: 420 }).success).toBe(false);
  });
});

describe('PnlTrend', () => {
  it('accepts the September and October months of B3', () => {
    const trend = {
      months: [
        {
          month: '2026-09',
          revenue_amount: 113_400,
          expenses_amount: 697_000,
          net_amount: -583_600,
        },
        { month: '2026-10', revenue_amount: 36_000, expenses_amount: -44_000, net_amount: 80_000 },
      ],
      generated_at: '2026-10-05T20:00:00+06:30',
    };
    expect(pnlTrendSchema.safeParse(trend).success).toBe(true);
  });
});
