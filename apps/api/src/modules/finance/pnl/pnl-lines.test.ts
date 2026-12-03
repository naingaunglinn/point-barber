import {
  type BusinessDate,
  type Mmk,
  PnlNoteCode,
  PnlScopeLevel,
  moneyFromWire,
  pnlReportSchema,
} from '@point/shared';
import { describe, expect, it } from 'vitest';

import type { RevenueFigures } from '../ports/pnl-ports.js';
import { composeExpenseLines, composeIncomeLines, composeReport } from './pnl-lines.js';
import type {
  CashOutOrigins,
  CategoryColumns,
  ExpenseGroup,
  LineContext,
  PnlCompleteness,
  ReversalRow,
} from './pnl-types.js';

// add-pnl task 1.7 — `composeExpenseLines`, `composeIncomeLines` and `composeReport` with the rows of the spec
// Purpose: the `this_month` and `returned` rows, the origin of a reversal, the salary line with and without the
// flag, the drill-down shapes, the master order (P7-RULE-17 · P7-RULE-11 · D-FIN-09 · owner E6).
const mmk = (n: number): Mmk => moneyFromWire(n);
const B3 = '3f9a2c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b';
const SALARY = 1;

function category(id: string, name: string, order: number, systemCode: number | null = null) {
  return { id, name_mm: name, name_en: name, sort_order: order, system_code: systemCode };
}
const salary = category('00000000-0000-4000-8000-000000000001', 'Salary', 1, SALARY);
const purchase = category('00000000-0000-4000-8000-000000000002', 'Product purchase', 2, 2);
const meals = category('00000000-0000-4000-8000-000000000003', 'Staff meals', 4);
const electricity = category('00000000-0000-4000-8000-000000000004', 'Electricity', 5);
const withdrawals = category('00000000-0000-4000-8000-000000000005', 'Unreturned withdrawals', 7);

const group = (cat: CategoryColumns, month: number, rows: number, reversal = 0): ExpenseGroup => ({
  category: cat,
  month_amount: mmk(month),
  month_rows: rows,
  reversal_amount: mmk(reversal),
});

const branchContext = (over: Partial<LineContext> = {}): LineContext => ({
  from: '2026-09-01',
  to: '2026-09-30',
  scope: { level: PnlScopeLevel.BRANCHES, branch_ids: [B3] },
  salary_detail: false,
  ...over,
});
const companyContext = (over: Partial<LineContext> = {}): LineContext => ({
  from: '2026-10-01',
  to: '2026-10-31',
  scope: { level: PnlScopeLevel.COMPANY },
  salary_detail: false,
  ...over,
});

const september = [
  group(electricity, 150_000, 1),
  group(meals, 12_000, 1),
  group(withdrawals, 50_000, 1),
  group(salary, 400_000, 1),
  group(purchase, 85_000, 1),
];

describe('composeExpenseLines · September at B3', () => {
  const { lines, total_amount, reversals_amount } = composeExpenseLines(
    september,
    [],
    new Map(),
    branchContext(),
  );

  it('lists the five categories in the master order and totals 697,000', () => {
    expect(lines.map((line) => line.category.name_mm)).toStrictEqual([
      'Salary',
      'Product purchase',
      'Staff meals',
      'Electricity',
      'Unreturned withdrawals',
    ]);
    expect(total_amount).toBe(697_000n);
    expect(reversals_amount).toBe(0n);
  });

  it('gives every plain category one this_month row', () => {
    const electric = lines.find((line) => line.category.id === electricity.id);
    expect(electric?.amount).toBe(150_000);
    expect(electric?.rows).toStrictEqual([
      {
        kind: 'this_month',
        label: null,
        original_date: null,
        original_amount: null,
        amount: 150_000,
      },
    ]);
    expect(electric?.salary_detail_available).toBe(false);
  });

  it('shows the drill-down of a branch line with branch_id as an array', () => {
    const electric = lines.find((line) => line.category.id === electricity.id);
    expect(electric?.drilldown).toStrictEqual({
      path: '/v1/expenses',
      query: {
        from: '2026-09-01',
        to: '2026-09-30',
        category_id: electricity.id,
        status: 2,
        branch_id: [B3],
      },
    });
  });

  it('the company line has no branch_id member', () => {
    const company = composeExpenseLines(september, [], new Map(), companyContext());
    const query = company.lines[2]?.drilldown?.query ?? {};
    expect(Object.keys(query)).toStrictEqual(['from', 'to', 'category_id', 'status']);
  });
});

describe('composeExpenseLines · the salary line', () => {
  it('a manager: one this_month row, no drill-down, the flag false, system_code 1', () => {
    const line = composeExpenseLines(september, [], new Map(), branchContext()).lines[0];
    expect(line?.system_code).toBe(1);
    expect(line?.category.system_code).toBe(1);
    expect(line?.amount).toBe(400_000);
    expect(line?.salary_detail_available).toBe(false);
    expect(line?.drilldown).toBeNull();
    expect(line?.rows).toStrictEqual([
      {
        kind: 'this_month',
        label: null,
        original_date: null,
        original_amount: null,
        amount: 400_000,
      },
    ]);
  });

  it('a company payroll viewer: the flag true and a drill-down to /v1/expenses', () => {
    const line = composeExpenseLines(
      september,
      [],
      new Map(),
      companyContext({ salary_detail: true, from: '2026-09-01', to: '2026-09-30' }),
    ).lines[0];
    expect(line?.salary_detail_available).toBe(true);
    expect(line?.drilldown?.path).toBe('/v1/expenses');
    expect(line?.drilldown?.query).toMatchObject({ category_id: salary.id, status: 2 });
  });

  it('a manual salary row joins the one line (400,000 + 25,000) whatever the row count', () => {
    const line = composeExpenseLines([group(salary, 425_000, 2)], [], new Map(), branchContext())
      .lines[0];
    expect(line?.amount).toBe(425_000);
    expect(line?.rows).toHaveLength(1);
  });

  it('no member names an employee, a run or a row count', () => {
    const line = composeExpenseLines([group(salary, 425_000, 2)], [], new Map(), branchContext())
      .lines[0];
    expect(JSON.stringify(line)).not.toMatch(/employee|run|rows_count|payroll/);
  });
});

const origins = (id: string, date: BusinessDate, amount: number): CashOutOrigins =>
  new Map([[id, { business_date: date, amount: mmk(amount) }]]);
const reversal = (
  id: string,
  date: BusinessDate,
  amount: number,
  cashOut: string | null = 'co-8',
): ReversalRow => ({
  id,
  category_id: withdrawals.id,
  expense_date: date,
  amount: mmk(amount),
  cash_out_id: cashOut,
});

describe('composeExpenseLines · returned cash (D-FIN-09 · P7-RULE-11)', () => {
  it('October at B3: a returned row with the date and amount of the cash out that was taken', () => {
    const composed = composeExpenseLines(
      [group(meals, 6_000, 1), group(withdrawals, 0, 0, -50_000)],
      [reversal('r1', '2026-10-03', -50_000)],
      origins('co-8', '2026-09-20', 50_000),
      companyContext(),
    );
    const line = composed.lines.find((l) => l.category.id === withdrawals.id);
    expect(line?.amount).toBe(-50_000);
    expect(line?.rows).toStrictEqual([
      {
        kind: 'returned',
        label: null,
        original_date: '2026-09-20',
        original_amount: 50_000,
        amount: -50_000,
      },
    ]);
    expect(composed.total_amount).toBe(-44_000n);
    expect(composed.reversals_amount).toBe(50_000n);
  });

  it('a mixed month: this_month 50,000 then returned −20,000 of an August cash out of 20,000', () => {
    const composed = composeExpenseLines(
      [group(withdrawals, 50_000, 1, -20_000)],
      [reversal('r2', '2026-09-12', -20_000, 'co-aug')],
      origins('co-aug', '2026-08-10', 20_000),
      branchContext(),
    );
    const line = composed.lines[0];
    expect(line?.amount).toBe(30_000);
    expect(line?.rows.map((row) => [row.kind, row.amount])).toStrictEqual([
      ['this_month', 50_000],
      ['returned', -20_000],
    ]);
    expect(line?.rows[1]).toMatchObject({ original_date: '2026-08-10', original_amount: 20_000 });
    expect(composed.reversals_amount).toBe(20_000n);
  });

  it('two returns of one cash out: two rows in date then id order, both with the origin of the one cash out', () => {
    const composed = composeExpenseLines(
      [group(withdrawals, 0, 0, -50_000)],
      [reversal('b', '2026-10-04', -20_000), reversal('a', '2026-10-03', -30_000)],
      origins('co-8', '2026-09-20', 50_000),
      companyContext(),
    );
    const rows = composed.lines[0]?.rows ?? [];
    expect(rows.map((row) => row.amount)).toStrictEqual([-30_000, -20_000]);
    expect(rows.every((row) => row.original_amount === 50_000)).toBe(true);
    expect(rows.every((row) => row.original_date === '2026-09-20')).toBe(true);
    expect(composed.lines[0]?.amount).toBe(-50_000);
  });

  it('the same two rows on one date are ordered by id', () => {
    const composed = composeExpenseLines(
      [group(withdrawals, 0, 0, -50_000)],
      [reversal('z', '2026-10-03', -20_000), reversal('y', '2026-10-03', -30_000)],
      origins('co-8', '2026-09-20', 50_000),
      companyContext(),
    );
    expect(composed.lines[0]?.rows.map((row) => row.amount)).toStrictEqual([-30_000, -20_000]);
  });

  it('an origin the port does not answer leaves the original date and amount null', () => {
    const composed = composeExpenseLines(
      [group(withdrawals, 0, 0, -50_000)],
      [reversal('r1', '2026-10-03', -50_000, 'gone')],
      new Map(),
      companyContext(),
    );
    expect(composed.lines[0]?.rows[0]).toMatchObject({
      original_date: null,
      original_amount: null,
    });
  });

  it('the two months net to 0 for the category: +50,000 then −50,000', () => {
    const sep = composeExpenseLines(
      [group(withdrawals, 50_000, 1)],
      [],
      new Map(),
      branchContext(),
    );
    const oct = composeExpenseLines(
      [group(withdrawals, 0, 0, -50_000)],
      [reversal('r1', '2026-10-03', -50_000)],
      origins('co-8', '2026-09-20', 50_000),
      companyContext(),
    );
    expect((sep.lines[0]?.amount ?? 0) + (oct.lines[0]?.amount ?? 0)).toBe(0);
  });
});

describe('composeExpenseLines · order and empty categories', () => {
  it('orders by sort_order, then name_mm, then id', () => {
    const a = category('00000000-0000-4000-8000-00000000000b', 'Same', 3);
    const b = category('00000000-0000-4000-8000-00000000000a', 'Same', 3);
    const c = category('00000000-0000-4000-8000-00000000000f', 'Alpha', 3);
    const d = category('00000000-0000-4000-8000-00000000000e', 'Zeta', 1);
    const lines = composeExpenseLines(
      [group(a, 1, 1), group(b, 1, 1), group(c, 1, 1), group(d, 1, 1)],
      [],
      new Map(),
      branchContext(),
    ).lines;
    expect(lines.map((line) => line.category.id)).toStrictEqual([
      '00000000-0000-4000-8000-00000000000e',
      '00000000-0000-4000-8000-00000000000f',
      '00000000-0000-4000-8000-00000000000a',
      '00000000-0000-4000-8000-00000000000b',
    ]);
  });

  it('lists no line when there is no group (a category with no counted row is not selected)', () => {
    const composed = composeExpenseLines([], [], new Map(), branchContext());
    expect(composed.lines).toStrictEqual([]);
    expect(composed.total_amount).toBe(0n);
  });
});

describe('composeIncomeLines', () => {
  it('lists two categories in the master order with an income drill-down', () => {
    const equipment = category('00000000-0000-4000-8000-000000000006', 'Sale of old equipment', 1);
    const other = category('00000000-0000-4000-8000-000000000007', 'Other income', 2);
    const lines = composeIncomeLines(
      [
        { category: other, amount: mmk(10_000) },
        { category: equipment, amount: mmk(20_000) },
      ],
      branchContext(),
    );
    expect(lines.map((line) => line.amount)).toStrictEqual([20_000, 10_000]);
    expect(lines[1]?.drilldown).toStrictEqual({
      path: '/v1/manual-incomes',
      query: {
        from: '2026-09-01',
        to: '2026-09-30',
        category_id: '00000000-0000-4000-8000-000000000007',
        status: 2,
        branch_id: [B3],
      },
    });
  });
});

const sept: RevenueFigures = {
  services_amount: mmk(88_000),
  products_amount: mmk(12_000),
  transport_amount: mmk(6_000),
  service_charge_amount: mmk(400),
  tax_amount: mmk(420),
  refunds_amount: mmk(-3_000),
  sales_net_amount: mmk(103_400),
  finished_sales_count: 10,
};
const closed: PnlCompleteness = {
  days_not_closed: 0,
  payroll_finalized: true,
  pending_expenses: { count: 1, amount: mmk(30_000) },
  pending_incomes: { count: 0, amount: mmk(0) },
  outstanding_must_return_amount: mmk(0),
};

describe('composeReport', () => {
  it('September at B3: sales net 103,400, total 113,400, expenses 697,000, net −583,600', () => {
    const report = composeReport({
      month: '2026-09',
      scope: { level: PnlScopeLevel.BRANCHES, branch_ids: [B3] },
      salary_detail: false,
      sales: sept,
      income_groups: [
        {
          category: category('00000000-0000-4000-8000-000000000007', 'Other income', 2),
          amount: mmk(10_000),
        },
      ],
      expense_groups: september,
      reversals: [],
      origins: new Map(),
      completeness: closed,
      generated_at: '2026-10-05T20:00:00+06:30',
    });
    expect(report.from).toBe('2026-09-01');
    expect(report.to).toBe('2026-09-30');
    expect(report.scope).toStrictEqual({ level: 'branches', branch_ids: [B3] });
    expect(report.revenue.sales_net_amount).toBe(103_400);
    expect(report.revenue.manual_incomes_amount).toBe(10_000);
    expect(report.revenue.total_amount).toBe(113_400);
    expect(report.expenses_total_amount).toBe(697_000);
    expect(report.net_amount).toBe(-583_600);
    expect(report.notes.map((note) => note.code)).toStrictEqual([PnlNoteCode.PENDING_EXPENSES]);
    expect(report.completeness.pending_expenses).toBe(1);
    expect(pnlReportSchema.safeParse(report).success).toBe(true);
  });

  it('the company scope has an empty branch_ids; the quiet month is all zeros', () => {
    const report = composeReport({
      month: '2025-01',
      scope: { level: PnlScopeLevel.COMPANY },
      salary_detail: true,
      sales: {
        ...sept,
        services_amount: mmk(0),
        products_amount: mmk(0),
        transport_amount: mmk(0),
        service_charge_amount: mmk(0),
        tax_amount: mmk(0),
        refunds_amount: mmk(0),
        sales_net_amount: mmk(0),
        finished_sales_count: 0,
      },
      income_groups: [],
      expense_groups: [],
      reversals: [],
      origins: new Map(),
      completeness: {
        ...closed,
        payroll_finalized: false,
        pending_expenses: { count: 0, amount: mmk(0) },
      },
      generated_at: '2026-10-05T20:00:00+06:30',
    });
    expect(report.scope).toStrictEqual({ level: 'company', branch_ids: [] });
    expect(report.expenses).toStrictEqual([]);
    expect(report.revenue.manual_incomes).toStrictEqual([]);
    expect(report.net_amount).toBe(0);
    expect(report.notes).toStrictEqual([{ code: PnlNoteCode.PAYROLL_NOT_FINALIZED }]);
    expect(pnlReportSchema.safeParse(report).success).toBe(true);
  });
});
