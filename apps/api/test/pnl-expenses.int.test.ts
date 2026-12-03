import { ExpenseSource, ExpenseStatus, PnlScopeLevel } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type Tx, TransactionRunner } from '../src/common/database/transaction-runner.js';
import { PnlExpenseReads } from '../src/modules/finance/index.js';
import { composeExpenseLines } from '../src/modules/finance/pnl/pnl-lines.js';
import type { PnlScope } from '../src/modules/finance/pnl/pnl-types.js';
import { PnlRepository } from '../src/modules/finance/repositories/pnl.repository.js';
import { buildCashReturn } from './builders/pnl.js';
import { insertCashOut } from './builders/cash-closing.js';
import { buildExpense } from './builders/finance.js';
import { seedPnlStory, type PnlStory } from './builders/pnl-story.js';
import { rolledBack } from './helpers/rolled-back.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-pnl tasks 3.1 – 3.4 — the expense lines and the reversal rows of the P&L (design D3 · P7-RULE-15 · P7-RULE-17 ·
// P7-RULE-11 · OPEN-25 · D-FIN-09 · READ_ROW_CEILING) on the rows of the spec Purpose. Scenarios that change the story
// are rolled back. Real PostgreSQL.
const { branches, users } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T20:00:00+06:30');
const B3: PnlScope = { level: PnlScopeLevel.BRANCHES, branch_ids: [branches.B3] };
const COMPANY: PnlScope = { level: PnlScopeLevel.COMPANY };
const MUST_RETURN = 'Temporary withdrawal — to be returned (owner / staff)';

let s: SeededApp;
let story: PnlStory;
let run: TransactionRunner['run'];

beforeAll(async () => {
  s = await seededApp(NOW);
  story = await seedPnlStory(s.prisma);
  const runner = s.app.get(TransactionRunner);
  run = runner.run.bind(runner);
}, 120_000);
afterAll(() => s.close());

const bounds = (month: string) => ({
  from: `${month}-01`,
  to: month === '2026-09' ? '2026-09-30' : month === '2026-10' ? '2026-10-31' : `${month}-28`,
});

/** The expense lines of a month the way `Pnl.compute` builds them, in the caller's transaction when given. */
async function expenses(scope: PnlScope, month: string, db?: Tx, salaryDetail = false) {
  const { from, to } = bounds(month);
  const work = async (tx: Tx) => {
    const read = await s.app.get(PnlExpenseReads).read(tx, { scope, from, to });
    return composeExpenseLines(read.groups, read.reversals, read.origins, {
      from,
      to,
      scope,
      salary_detail: salaryDetail,
    });
  };
  return db === undefined ? run(work) : work(db);
}

const amountsOf = (lines: Awaited<ReturnType<typeof expenses>>['lines']) =>
  Object.fromEntries(lines.map((line) => [line.category.name_mm, line.amount]));

describe('3.1 · the counted expenses (P7-RULE-15 · P7-RULE-17)', () => {
  it('B3 in September: the five categories and 697,000 — rejected, deleted and pending rows add nothing', async () => {
    const { lines, total_amount } = await expenses(B3, '2026-09');
    expect(amountsOf(lines)).toStrictEqual({
      Salary: 400_000,
      'Product purchase': 85_000,
      'Staff meals': 12_000,
      Electricity: 150_000,
      'Unreturned withdrawals': 50_000,
    });
    expect(total_amount).toBe(697_000n);
    expect(lines.some((line) => line.category.name_mm.startsWith('Supplies'))).toBe(false);
  });

  it('the expense date decides, not the day the row was posted: the purchase of 28/Sep (posted 02/Oct) is September', async () => {
    const september = await expenses(B3, '2026-09');
    const october = await expenses(B3, '2026-10');
    expect(amountsOf(september.lines)['Product purchase']).toBe(85_000);
    expect(amountsOf(october.lines)['Product purchase']).toBeUndefined();
  });

  it('payroll at the end of the period: Salary 400,000 in September, no Salary line in October', async () => {
    expect(amountsOf((await expenses(B3, '2026-10')).lines).Salary).toBeUndefined();
    expect(amountsOf((await expenses(B3, '2026-09')).lines).Salary).toBe(400_000);
  });

  it('a reopened payroll leaves the P&L: the source 3 row soft-deleted, 297,000', async () => {
    await rolledBack(run, async (tx) => {
      await tx.expenses.updateMany({
        where: { source: ExpenseSource.PAYROLL, deleted_at: null },
        data: {
          deleted_at: NOW,
          deleted_by_user_id: users.E001,
          deletion_reason: 'Payroll reopened — wrong hours',
          payroll_entry_branch_allocation_id: null,
        },
      });
      const { lines, total_amount } = await expenses(B3, '2026-09', tx);
      expect(amountsOf(lines).Salary).toBeUndefined();
      expect(total_amount).toBe(297_000n);
    });
  });

  it('a cash-out expense (03/Oct) and a must-return expense (30/Sep): October Staff meals 6,000, September Unreturned 50,000', async () => {
    expect(amountsOf((await expenses(B3, '2026-10')).lines)['Staff meals']).toBe(6_000);
    expect(amountsOf((await expenses(B3, '2026-09')).lines)['Unreturned withdrawals']).toBe(50_000);
  });

  it('a cancelled cash out: its expense row soft-deleted, October has no Staff meals line', async () => {
    await rolledBack(run, async (tx) => {
      await tx.expenses.updateMany({
        where: { source: ExpenseSource.CASH_OUT, deleted_at: null },
        data: {
          deleted_at: NOW,
          deleted_by_user_id: users.E001,
          deletion_reason: 'Cash out cancelled',
        },
      });
      expect(amountsOf((await expenses(B3, '2026-10', tx)).lines)['Staff meals']).toBeUndefined();
    });
  });

  it('the dates 30/Sep and 01/Oct: Electricity 155,000 in September and 6,000 in October', async () => {
    await rolledBack(run, async (tx) => {
      await buildExpense(tx, {
        date: '2026-09-30',
        amount: 5_000n,
        category: await category(tx, 'Electricity'),
      });
      await buildExpense(tx, {
        date: '2026-10-01',
        amount: 6_000n,
        category: await category(tx, 'Electricity'),
      });
      expect(amountsOf((await expenses(B3, '2026-09', tx)).lines).Electricity).toBe(155_000);
      expect(amountsOf((await expenses(B3, '2026-10', tx)).lines).Electricity).toBe(6_000);
    });
  });

  it('only APPROVED rows count: a PENDING and a REJECTED expense of the month add nothing', async () => {
    await rolledBack(run, async (tx) => {
      const electricity = await category(tx, 'Electricity');
      await buildExpense(tx, {
        date: '2026-10-06',
        amount: 7_000n,
        category: electricity,
        status: ExpenseStatus.PENDING,
      });
      await buildExpense(tx, {
        date: '2026-10-06',
        amount: 9_000n,
        category: electricity,
        status: ExpenseStatus.REJECTED,
      });
      expect(amountsOf((await expenses(B3, '2026-10', tx)).lines).Electricity).toBeUndefined();
    });
  });

  it('a company-wide row is only in the company P&L: B3 has no Supplies line, the company has 200,000', async () => {
    expect(
      (await expenses(B3, '2026-10')).lines.some((line) =>
        line.category.name_mm.startsWith('Supplies'),
      ),
    ).toBe(false);
    const company = await expenses(COMPANY, '2026-10');
    expect(amountsOf(company.lines)['Supplies & services (non-stock)']).toBe(200_000);
    // 6,000 + 40,000 + 200,000 − 50,000
    expect(company.total_amount).toBe(196_000n);
  });

  it('branches combined leave the company-wide rows out', async () => {
    const combined: PnlScope = {
      level: PnlScopeLevel.BRANCHES,
      branch_ids: [branches.B1, branches.B3].sort(),
    };
    const { lines, total_amount } = await expenses(combined, '2026-10');
    expect(amountsOf(lines)).toStrictEqual({
      'Staff meals': 6_000,
      Electricity: 40_000,
      'Unreturned withdrawals': -50_000,
    });
    expect(total_amount).toBe(-4_000n);
  });

  it('a manual salary row joins the one Salary line: 425,000, one row, no name of an employee', async () => {
    await rolledBack(run, async (tx) => {
      await buildExpense(tx, {
        date: '2026-09-28',
        amount: 25_000n,
        category: await category(tx, 'Salary'),
      });
      const { lines } = await expenses(B3, '2026-09', tx);
      const salary = lines.find((line) => line.category.name_mm === 'Salary');
      expect(salary?.amount).toBe(425_000);
      expect(salary?.rows).toHaveLength(1);
    });
  });
});

async function category(db: Tx, nameEn: string): Promise<string> {
  return (
    await db.expense_categories.findFirstOrThrow({
      where: { name_en: nameEn, archived_at: null },
      select: { id: true },
    })
  ).id;
}

describe('3.3 · the reversal rows (D-FIN-09 · OPEN-25 · P7-RULE-11)', () => {
  it('October at B3: −50,000 as one returned row with the date and amount of the cash out', async () => {
    const { lines, reversals_amount, total_amount } = await expenses(B3, '2026-10');
    const line = lines.find((l) => l.category.name_mm === 'Unreturned withdrawals');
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
    expect(reversals_amount).toBe(50_000n);
    expect(total_amount).toBe(-44_000n);
  });

  it('cash returned into the B1 drawer: the row still belongs to B3, B1 holds none', async () => {
    await rolledBack(run, async (tx) => {
      await tx.cash_returns.update({
        where: { id: story.cashReturn50 },
        data: { branch_id: branches.B1 },
      });
      const b3 = await expenses(B3, '2026-10', tx);
      const b1 = await expenses(
        { level: PnlScopeLevel.BRANCHES, branch_ids: [branches.B1] },
        '2026-10',
        tx,
      );
      expect(b3.reversals_amount).toBe(50_000n);
      expect(b1.reversals_amount).toBe(0n);
    });
  });

  it('a month with both kinds of row: an August cash out of 20,000 returned on 12/Sep', async () => {
    await rolledBack(run, async (tx) => {
      const cashOut = await insertCashOut(tx, {
        reason: MUST_RETURN,
        amount: 20_000n,
        date: '2026-08-10',
      });
      const unreturned = await category(tx, 'Unreturned withdrawals');
      const charged = await buildExpense(tx, {
        source: ExpenseSource.MUST_RETURN_AUTO,
        category: unreturned,
        amount: 20_000n,
        date: '2026-08-31',
        cashOutId: cashOut,
      });
      const back = await buildCashReturn(tx, {
        cashOutId: cashOut,
        branch: branches.B3,
        amount: 20_000n,
        date: '2026-09-12',
      });
      await buildExpense(tx, {
        source: ExpenseSource.CASH_RETURN_REVERSAL,
        category: unreturned,
        amount: -20_000n,
        date: '2026-09-12',
        originalExpenseId: charged,
        cashReturnId: back,
      });
      const { lines, reversals_amount, total_amount } = await expenses(B3, '2026-09', tx);
      const line = lines.find((l) => l.category.name_mm === 'Unreturned withdrawals');
      expect(line?.amount).toBe(30_000);
      expect(
        line?.rows.map((row) => [row.kind, row.amount, row.original_date, row.original_amount]),
      ).toStrictEqual([
        ['this_month', 50_000, null, null],
        ['returned', -20_000, '2026-08-10', 20_000],
      ]);
      expect(reversals_amount).toBe(20_000n);
      expect(total_amount).toBe(677_000n);
    });
  });

  it('two returns of one cash out: two returned rows, both with the origin of that one cash out', async () => {
    await rolledBack(run, async (tx) => {
      const cashOut = await insertCashOut(tx, {
        reason: MUST_RETURN,
        amount: 40_000n,
        date: '2026-08-20',
      });
      const unreturned = await category(tx, 'Unreturned withdrawals');
      const charged = await buildExpense(tx, {
        source: ExpenseSource.MUST_RETURN_AUTO,
        category: unreturned,
        amount: 40_000n,
        date: '2026-08-31',
        cashOutId: cashOut,
      });
      for (const [date, amount] of [
        ['2026-10-03', 25_000n],
        ['2026-10-04', 15_000n],
      ] as const) {
        const back = await buildCashReturn(tx, {
          cashOutId: cashOut,
          branch: branches.B3,
          amount,
          date,
        });
        await buildExpense(tx, {
          source: ExpenseSource.CASH_RETURN_REVERSAL,
          category: unreturned,
          amount: -amount,
          date,
          originalExpenseId: charged,
          cashReturnId: back,
        });
      }
      const { lines, reversals_amount } = await expenses(B3, '2026-10', tx);
      const rows = lines.find((l) => l.category.name_mm === 'Unreturned withdrawals')?.rows ?? [];
      const mine = rows.filter((row) => row.original_amount === 40_000);
      expect(mine.map((row) => row.amount).sort((a, b) => a - b)).toStrictEqual([-25_000, -15_000]);
      expect(
        mine.every((row) => row.original_date === '2026-08-20' && row.kind === 'returned'),
      ).toBe(true);
      expect(rows.at(-1)?.amount).toBe(-15_000);
      expect(reversals_amount).toBe(90_000n);
    });
  });

  it('the two months net to zero: +50,000 in September and −50,000 in October', async () => {
    const sep = (await expenses(B3, '2026-09')).lines.find(
      (l) => l.category.name_mm === 'Unreturned withdrawals',
    );
    const oct = (await expenses(B3, '2026-10')).lines.find(
      (l) => l.category.name_mm === 'Unreturned withdrawals',
    );
    expect((sep?.amount ?? 0) + (oct?.amount ?? 0)).toBe(0);
  });

  const generate = async (tx: Tx, rows: number): Promise<void> => {
    const cashOut = await insertCashOut(tx, {
      reason: MUST_RETURN,
      amount: 2_000_000n,
      date: '2026-02-10',
    });
    const unreturned = await category(tx, 'Unreturned withdrawals');
    const charged = await buildExpense(tx, {
      source: ExpenseSource.MUST_RETURN_AUTO,
      category: unreturned,
      amount: 2_000_000n,
      date: '2026-02-28',
      cashOutId: cashOut,
    });
    await tx.$executeRaw`
      INSERT INTO cash_returns (id, client_request_id, cash_out_id, branch_id, amount, returned_at, business_date, received_by_user_id)
      SELECT gen_random_uuid(), gen_random_uuid(), ${cashOut}::uuid, ${branches.B3}::uuid, 1,
             '2026-03-15T10:00:00+06:30'::timestamptz, '2026-03-15'::date, ${users.E001}::uuid
      FROM generate_series(1, ${rows})`;
    await tx.$executeRaw`
      INSERT INTO expenses (id, company_id, branch_id, category_id, source, amount, expense_date, status,
                            requested_by_user_id, approved_by_user_id, approved_at, original_expense_id, cash_return_id,
                            created_at, updated_at)
      SELECT gen_random_uuid(), e.company_id, e.branch_id, e.category_id, 6, -1, '2026-03-15'::date, 2,
             ${users.E001}::uuid, ${users.E001}::uuid, now(), e.id, r.id, now(), now()
      FROM expenses e, cash_returns r
      WHERE e.id = ${charged}::uuid AND r.cash_out_id = ${cashOut}::uuid`;
  };

  it('the ceiling: 1,000 reversal rows are answered, 1,001 fail loudly with the name of the read', async () => {
    await rolledBack(run, async (tx) => {
      await generate(tx, 1_000);
      const repository = s.app.get(PnlRepository);
      const company = await tx.companies.findFirstOrThrow({ select: { id: true } });
      const range = { company_id: company.id, from: '2026-03-01', to: '2026-03-31' };
      expect(await repository.reversalRows(tx, B3, range)).toHaveLength(1_000);
    });
    await rolledBack(run, async (tx) => {
      await generate(tx, 1_001);
      const repository = s.app.get(PnlRepository);
      const company = await tx.companies.findFirstOrThrow({ select: { id: true } });
      const range = { company_id: company.id, from: '2026-03-01', to: '2026-03-31' };
      await expect(repository.reversalRows(tx, B3, range)).rejects.toThrow(/pnl reversal rows/);
    });
  }, 60_000);
});
