import { Injectable } from '@nestjs/common';
import { type CommissionPreviewItem, type Mmk, monthBounds, sumMoney } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { reversalLines } from '../calc/reversal.js';
import { CommissionPreview } from '../../commission/index.js';
import { PAYROLL_PAGE, readAllPages } from '../inputs/payroll-input-limits.js';
import { PayrollInputRegistry } from '../inputs/payroll-input-registry.js';
import { CommissionPayrollReportRepository } from '../repositories/commission-payroll-report.repository.js';
import { PayrollRunsRepository } from '../repositories/payroll-runs.repository.js';
import { type MonthRow, tierReached } from './month-row.js';

// The provisional months of report ⑦ (add-reports-operations design D3 item 2 · owner OP-M1 = A · P5.CMS.01): a month
// of the period without a run in status 3 – 5 shows, per employee, the figures of the P5.CMS.01 preview service
// (base, commission, tier reached) and the REVERSAL commissions that a Calculate of that month would book, with
// the pay members null. The preview itself still answers `reversal_amount` 0 on `main` (add-payroll-runs task 5.10
// is open), so the reversals come from the engine's own `reversalLines` on the same three reads that Calculate
// uses (refund items of the span, the EARN lines they hang on, the refunds already reversed by a final run): one
// rule, no second formula. The preview runs once per month (and per listed branch), the reversal inputs once for
// the whole span.

interface Figures {
  readonly commissionable: Mmk[];
  readonly commission: Mmk[];
  readonly reversal: Mmk[];
  readonly breakdowns: unknown[];
}

@Injectable()
export class ProvisionalCommission {
  constructor(
    private readonly preview: CommissionPreview,
    private readonly registry: PayrollInputRegistry,
    private readonly runs: PayrollRunsRepository,
    private readonly repository: CommissionPayrollReportRepository,
  ) {}

  async rows(
    db: Tx,
    input: {
      readonly months: readonly string[];
      readonly employeeIds: readonly string[] | undefined;
      readonly branchIds: readonly string[] | undefined;
    },
  ): Promise<MonthRow[]> {
    const { months, employeeIds, branchIds } = input;
    if (months.length === 0) return [];
    const wanted = (id: string): boolean =>
      employeeIds === undefined || employeeIds.length === 0 || employeeIds.includes(id);
    const reversals = await this.reversals(db, months, branchIds);
    const perMonth = new Map<string, Map<string, Figures>>();
    const figuresOf = (month: string, employee: string): Figures => {
      const byEmployee = perMonth.get(month) ?? new Map<string, Figures>();
      perMonth.set(month, byEmployee);
      const figures = byEmployee.get(employee) ?? {
        commissionable: [],
        commission: [],
        reversal: [],
        breakdowns: [],
      };
      byEmployee.set(employee, figures);
      return figures;
    };
    for (const month of months) {
      const items = new Map<string, CommissionPreviewItem>();
      for (const branch of branchIds === undefined || branchIds.length === 0
        ? [undefined]
        : branchIds) {
        const answer = await this.preview.forMonth(db, {
          month,
          ...(branch === undefined ? {} : { branch_id: branch }),
        });
        for (const item of answer.items) items.set(item.assignment_id, item);
      }
      for (const item of items.values()) {
        if (!wanted(item.employee.id)) continue;
        const figures = figuresOf(month, item.employee.id);
        figures.commissionable.push(BigInt(item.commissionable_amount) as Mmk);
        figures.commission.push(BigInt(item.commission_amount) as Mmk);
        figures.breakdowns.push(item.tier_breakdown);
      }
      for (const line of reversals.get(month) ?? []) {
        if (wanted(line.employee_id)) figuresOf(month, line.employee_id).reversal.push(line.amount);
      }
    }
    const cells = await this.repository.employeeCells(db, [
      ...new Set([...perMonth.values()].flatMap((byEmployee) => [...byEmployee.keys()])),
    ]);
    return [...perMonth.entries()].flatMap(([month, byEmployee]) =>
      [...byEmployee.entries()].flatMap(([employee, figures]): MonthRow[] => {
        const cell = cells.get(employee);
        if (cell === undefined) return [];
        return [
          {
            month,
            run_id: null,
            run_status: null,
            provisional: true,
            employee: cell,
            commissionable: sumMoney(figures.commissionable),
            tier_reached: tierReached(figures.breakdowns),
            commission: sumMoney(figures.commission),
            reversal: sumMoney(figures.reversal),
            basic: null,
            gross: null,
            deduction: null,
            net: null,
            paid_at: null,
          },
        ];
      }),
    );
  }

  /** Per month: the REVERSAL commissions (≤ 0) of the refunds that month's Calculate would book, per employee. */
  private async reversals(
    db: Tx,
    months: readonly string[],
    branchIds: readonly string[] | undefined,
  ): Promise<Map<string, { employee_id: string; amount: Mmk }[]>> {
    const first = months[0];
    const last = months.at(-1);
    if (first === undefined || last === undefined) return new Map();
    const span = { from: monthBounds(`${first}-01`).first, to: monthBounds(`${last}-01`).last };
    const refunds = await readAllPages(
      (cursor) => this.registry.sales.refundItems(db, { ...span, cursor, limit: PAYROLL_PAGE }),
      'payroll refund items',
    );
    const ids = refunds.map((refund) => refund.refund_item_id);
    const originals = await this.runs.frozenEarnLines(
      db,
      refunds.map((refund) => refund.sale_item_id),
    );
    const reversed = await this.repository.reversedByFinalRuns(db, ids);
    return new Map(
      months.map((month) => {
        const { first: start, last: end } = monthBounds(`${month}-01`);
        const lines = reversalLines(refunds, originals, { start, end }, reversed)
          .filter(
            (line) =>
              branchIds === undefined ||
              branchIds.length === 0 ||
              branchIds.includes(line.branch_id),
          )
          .map((line) => ({ employee_id: line.employee_id, amount: line.commission_amount }));
        return [month, lines];
      }),
    );
  }
}
