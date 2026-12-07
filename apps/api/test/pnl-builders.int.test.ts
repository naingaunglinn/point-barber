import { PayrollRunStatus, RefundKind, businessDateOf, moneyFromWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import {
  buildCashReturn,
  buildClosedMonth,
  buildFinishedSale,
  buildPayrollRun,
  buildRefund,
} from './builders/pnl.js';
import { companyPnlViewer, seedPnlStory, type PnlStory } from './builders/pnl-story.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { rolledBack } from './helpers/rolled-back.js';

// add-pnl tasks 1.10 and 1.11 (CG-TEST-04 · CG-TEST-08) — each builder of `builders/pnl.ts` against the DB CHECKs it
// must meet, and the September and October rows of the spec Purpose as one fixture function: a smoke test that it
// sums to the Purpose figures (September B3 services 88,000, October B3 services 44,000). Real PostgreSQL.
const { branches } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T20:00:00+06:30');

let s: SeededApp;
let story: PnlStory;
let run: TransactionRunner['run'];

beforeAll(async () => {
  s = await seededApp(NOW);
  story = await seedPnlStory(s.prisma);
  run = s.app.get(TransactionRunner).run.bind(s.app.get(TransactionRunner));
}, 120_000);
afterAll(() => s.close());

const lineTotal = async (
  branch: string,
  from: string,
  to: string,
  type: number,
): Promise<bigint> => {
  const rows = await s.prisma.$queryRaw<{ total: bigint }[]>`
    SELECT COALESCE(SUM(i.line_total_amount), 0)::bigint AS total
    FROM sale_items i JOIN sales s ON s.id = i.sale_id
    WHERE s.status = 2 AND i.removed_at IS NULL AND s.branch_id = ${branch}::uuid
      AND s.business_date BETWEEN ${from}::date AND ${to}::date AND i.line_type = ${type}`;
  return rows[0]?.total ?? 0n;
};

describe('1.11 · the story sums to the Purpose figures', () => {
  it('September at B3: services 88,000, products 12,000, transport 6,000', async () => {
    expect(await lineTotal(branches.B3, '2026-09-01', '2026-09-30', 1)).toBe(88_000n);
    expect(await lineTotal(branches.B3, '2026-09-01', '2026-09-30', 2)).toBe(12_000n);
    expect(await lineTotal(branches.B3, '2026-09-01', '2026-09-30', 3)).toBe(6_000n);
  });

  it('October: B3 services 44,000, B1 60,000, B2 70,000', async () => {
    expect(await lineTotal(branches.B3, '2026-10-01', '2026-10-31', 1)).toBe(44_000n);
    expect(await lineTotal(branches.B1, '2026-10-01', '2026-10-31', 1)).toBe(60_000n);
    expect(await lineTotal(branches.B2, '2026-10-01', '2026-10-31', 1)).toBe(70_000n);
  });

  it('the identity Σ line_total + service charge = total − tax holds for every fixture sale', async () => {
    const rows = await s.prisma.$queryRaw<{ receipt: string }[]>`
      SELECT s.receipt_number AS receipt FROM sales s
      WHERE s.status = 2
        AND (SELECT COALESCE(SUM(i.line_total_amount), 0) FROM sale_items i
             WHERE i.sale_id = s.id AND i.removed_at IS NULL) + s.service_charge_amount
            <> s.total_amount - s.tax_amount`;
    expect(rows).toStrictEqual([]);
  });

  it('the late sale and the discount split', async () => {
    const late = await s.prisma.sales.findFirstOrThrow({
      where: { receipt_number: 'B3-2026-SEP-00010' },
    });
    expect(late.total_amount).toBe(8_820n);
    expect(late.service_charge_amount).toBe(400n);
    expect(late.tax_amount).toBe(420n);
    expect(businessDateOf(late.business_date ?? new Date(0))).toBe('2026-09-30');
    const split = await s.prisma.sale_items.findMany({
      where: { sale_id: story.sales.get('B3-2026-SEP-00008')?.saleId ?? '' },
      select: { line_total_amount: true },
      orderBy: { sort_order: 'asc' },
    });
    expect(split.map((line) => line.line_total_amount)).toStrictEqual([7_273n, 2_727n]);
  });

  it('refunds: the kind 2 change of 25/Sep, the kind 1 Shave of 29/Sep and the Haircut of 03/Oct', async () => {
    const rows = await s.prisma.refunds.findMany({
      select: { refund_receipt_number: true, kind: true, amount: true },
      orderBy: { refund_receipt_number: 'asc' },
    });
    expect(rows).toStrictEqual([
      { refund_receipt_number: 'B3-RF-2026-OCT-00002', kind: 1, amount: 8_000n },
      { refund_receipt_number: 'B3-RF-2026-SEP-00001', kind: 2, amount: 2_000n },
      { refund_receipt_number: 'B3-RF-2026-SEP-00002', kind: 1, amount: 3_000n },
    ]);
  });

  it('the cash out ⑧ story: the reversal row points at the September source 5 row', async () => {
    const reversal = await s.prisma.expenses.findUniqueOrThrow({ where: { id: story.reversal } });
    expect(reversal.original_expense_id).toBe(story.source5);
    expect(reversal.cash_return_id).toBe(story.cashReturn50);
    expect(reversal.amount).toBe(-50_000n);
    const source5 = await s.prisma.expenses.findUniqueOrThrow({ where: { id: story.source5 } });
    expect(source5.cash_out_id).toBe(story.cashOut50);
  });

  it('the closings and the payroll run of the Purpose', async () => {
    expect(
      await s.prisma.daily_closings.count({ where: { branch_id: branches.B3, status: 2 } }),
    ).toBe(34);
    expect(await s.prisma.daily_closings.count({ where: { branch_id: branches.B1 } })).toBe(1);
    const runRow = await s.prisma.payroll_runs.findUniqueOrThrow({ where: { id: story.runId } });
    expect(runRow.status).toBe(PayrollRunStatus.FINALIZED);
  });

  it('the role "Company P&L viewer" holds pnl.view at company scope and nothing else', async () => {
    const assignment = await companyPnlViewer(s.prisma);
    const codes = await s.prisma.$queryRaw<{ code: string }[]>`
      SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
      WHERE rp.role_id = ${assignment.roleId}::uuid`;
    expect(codes).toStrictEqual([{ code: 'pnl.view' }]);
  });
});

describe('1.10 · buildFinishedSale', () => {
  it('a sale with service charge and tax meets sales_amounts_chk: total 8,820', async () => {
    await rolledBack(run, async (tx) => {
      const built = await buildFinishedSale(tx, {
        receipt: 'B3-2026-JAN-00001',
        branch: branches.B3,
        at: new Date('2026-01-10T10:00:00+06:30'),
        lines: [{ service: 'HAIRCUT', name: 'Haircut', price: 8_000, by: 'E004' }],
        serviceCharge: 400,
        tax: 420,
      });
      const row = await tx.sales.findUniqueOrThrow({ where: { id: built.saleId } });
      expect(row.total_amount).toBe(8_820n);
      expect(row.status).toBe(2);
    });
  });

  it('its business date is the Myanmar date: 23:59 and 00:00 fall on different days (17:30 UTC)', async () => {
    await rolledBack(run, async (tx) => {
      const late = await buildFinishedSale(tx, {
        receipt: 'B3-2026-JAN-00002',
        branch: branches.B3,
        at: new Date('2026-01-10T23:59:00+06:30'),
        lines: [{ product: 'POMADE', name: 'Pomade', price: 1_000 }],
      });
      const next = await buildFinishedSale(tx, {
        receipt: 'B3-2026-JAN-00003',
        branch: branches.B3,
        at: new Date('2026-01-11T00:00:00+06:30'),
        lines: [{ product: 'POMADE', name: 'Pomade', price: 1_000 }],
      });
      const rows = await tx.sales.findMany({
        where: { id: { in: [late.saleId, next.saleId] } },
        select: { id: true, business_date: true },
      });
      const day = (id: string) =>
        businessDateOf(rows.find((row) => row.id === id)?.business_date ?? new Date(0));
      expect(day(late.saleId)).toBe('2026-01-10');
      expect(day(next.saleId)).toBe('2026-01-11');
    });
  });

  it('an OPEN and a CANCELLED sale carry no receipt; a removed line is in no total', async () => {
    await rolledBack(run, async (tx) => {
      const open = await buildFinishedSale(tx, {
        receipt: 'B3-OPEN',
        branch: branches.B3,
        at: new Date('2026-01-12T10:00:00+06:30'),
        lines: [{ service: 'HAIRCUT', name: 'Haircut', price: 8_000, by: 'E004' }],
        state: 'open',
      });
      const cancelled = await buildFinishedSale(tx, {
        receipt: 'B3-CANCELLED',
        branch: branches.B3,
        at: new Date('2026-01-12T11:00:00+06:30'),
        lines: [{ service: 'HAIRCUT', name: 'Haircut', price: 8_000, by: 'E004' }],
        state: 'cancelled',
      });
      const withRemoved = await buildFinishedSale(tx, {
        receipt: 'B3-2026-JAN-00004',
        branch: branches.B3,
        at: new Date('2026-01-12T12:00:00+06:30'),
        lines: [
          { service: 'HAIRCUT', name: 'Haircut', price: 8_000, by: 'E004' },
          { service: 'HAIR_WASH', name: 'Hair wash', price: 2_000, by: 'E004', removed: true },
        ],
      });
      const status = async (id: string) =>
        (await tx.sales.findUniqueOrThrow({ where: { id } })).status;
      expect(await status(open.saleId)).toBe(1);
      expect(await status(cancelled.saleId)).toBe(0);
      const finished = await tx.sales.findUniqueOrThrow({ where: { id: withRemoved.saleId } });
      expect(finished.total_amount).toBe(8_000n);
    });
  });

  it('the database refuses a transport line with a discount', async () => {
    await expect(
      rolledBack(run, (tx) =>
        buildFinishedSale(tx, {
          receipt: 'B3-2026-JAN-00005',
          branch: branches.B3,
          at: new Date('2026-01-13T10:00:00+06:30'),
          lines: [{ name: 'Transport', price: 6_000, transport: true, discount: 500 }],
        }),
      ),
    ).rejects.toThrow();
  });
});

describe('1.10 · buildRefund', () => {
  it('a refund of a business date carries that date; a midnight instant moves it (17:30 UTC)', async () => {
    await rolledBack(run, async (tx) => {
      const base = await buildFinishedSale(tx, {
        receipt: 'B3-2026-JAN-00006',
        branch: branches.B3,
        at: new Date('2026-01-14T10:00:00+06:30'),
        lines: [{ product: 'POMADE', name: 'Pomade', price: 12_000 }],
      });
      const first = await buildRefund(tx, {
        saleId: base.saleId,
        branch: branches.B3,
        kind: RefundKind.SALE_REFUND,
        amount: moneyFromWire(2_000),
        receipt: 'B3-RF-2026-JAN-00001',
        at: new Date('2026-01-14T23:59:00+06:30'),
        items: [{ saleItemId: base.items[0] ?? '', quantity: 1, amount: moneyFromWire(2_000) }],
      });
      const second = await buildRefund(tx, {
        saleId: base.saleId,
        branch: branches.B3,
        kind: RefundKind.OVERPAYMENT_RETURN,
        amount: moneyFromWire(500),
        receipt: 'B3-RF-2026-JAN-00002',
        businessDate: '2026-01-15',
        method: 'KBZPAY',
      });
      const rows = await tx.refunds.findMany({
        where: { id: { in: [first, second] } },
        select: { id: true, business_date: true, kind: true },
      });
      const day = (id: string) =>
        businessDateOf(rows.find((row) => row.id === id)?.business_date ?? new Date(0));
      expect(day(first)).toBe('2026-01-14');
      expect(day(second)).toBe('2026-01-15');
    });
  });
});

describe('1.10 · buildPayrollRun and buildClosedMonth', () => {
  it('a run in each status meets payroll_runs_status_fields_chk', async () => {
    await rolledBack(run, async (tx) => {
      const statuses = [
        PayrollRunStatus.DRAFT,
        PayrollRunStatus.CALCULATED,
        PayrollRunStatus.FINALIZED,
        PayrollRunStatus.PUBLISHED,
        PayrollRunStatus.PAID,
      ] as const;
      let month = 1;
      for (const status of statuses) {
        const stamp = `2026-${String(month).padStart(2, '0')}`;
        const { runId } = await buildPayrollRun(tx, {
          status,
          start: `${stamp}-01`,
          end: `${stamp}-28`,
        });
        const row = await tx.payroll_runs.findUniqueOrThrow({ where: { id: runId } });
        expect(row.status).toBe(status);
        month += 1;
      }
    });
  });

  it('two runs of one company may not overlap (payroll_runs_no_overlap)', async () => {
    await expect(
      rolledBack(run, async (tx) => {
        await buildPayrollRun(tx, {
          status: PayrollRunStatus.FINALIZED,
          start: '2026-06-01',
          end: '2026-06-30',
        });
        await buildPayrollRun(tx, {
          status: PayrollRunStatus.FINALIZED,
          start: '2026-06-15',
          end: '2026-07-14',
        });
      }),
    ).rejects.toThrow();
  });

  it('a salary row is a source 3 expense dated the period end, with its allocation', async () => {
    await rolledBack(run, async (tx) => {
      const { expenseIds } = await buildPayrollRun(tx, {
        status: PayrollRunStatus.FINALIZED,
        start: '2026-03-01',
        end: '2026-03-31',
        salaries: [{ branch: branches.B1, amount: 300_000n, employee: 'E006' }],
      });
      const row = await tx.expenses.findUniqueOrThrow({ where: { id: expenseIds[0] ?? '' } });
      expect(row.source).toBe(3);
      expect(businessDateOf(row.expense_date)).toBe('2026-03-31');
      expect(row.branch_id).toBe(branches.B1);
    });
  });

  it('a closed month has one CLOSED row per day, up to `through` when given', async () => {
    await rolledBack(run, async (tx) => {
      expect(await buildClosedMonth(tx, { branch: branches.B2, month: '2026-02' })).toBe(28);
      expect(
        await buildClosedMonth(tx, {
          branch: branches.B2,
          month: '2026-03',
          through: '2026-03-04',
        }),
      ).toBe(4);
      expect(await tx.daily_closings.count({ where: { branch_id: branches.B2, status: 2 } })).toBe(
        33,
      );
    });
  });

  it('a cash return is refused when it is 0 (cash_returns_amount_chk)', async () => {
    await expect(
      rolledBack(run, (tx) =>
        buildCashReturn(tx, {
          cashOutId: story.cashOut30,
          branch: branches.B3,
          amount: 0n,
          date: '2026-10-05',
        }),
      ),
    ).rejects.toThrow();
  });
});
