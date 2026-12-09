import { Injectable } from '@nestjs/common';
import {
  type CommissionPreviewItem,
  type Mmk,
  monthBounds,
  subtractMoney,
  sumMoney,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { Clock } from '../../../common/clock/clock.js';
import { earnLineCommissions } from '../calc/largest-remainder.js';
import { reversalLines } from '../calc/reversal.js';
import { CommissionPreview } from '../../commission/index.js';
import { PAYROLL_PAGE, readAllPages } from '../inputs/payroll-input-limits.js';
import { PayrollInputRegistry } from '../inputs/payroll-input-registry.js';
import { CommissionPayrollReportRepository } from '../repositories/commission-payroll-report.repository.js';
import type { SaleServiceLine } from '../inputs/payroll-input-ports.js';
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
//
// Under `branch_id` (owner OP-M3 = A, "split by the branch of the sale" — point-sdd #40 comment 7547233701) the
// preview is read WITHOUT the branch and each item is split into its sale lines by P5-RULE-02's rule: the item's
// commission shared over the lines by their base, largest remainder (`earnLineCommissions`, the engine's own), so
// the lines add up to the item exactly; the listed branches' lines are summed.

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
    private readonly clock: Clock,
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
    const split = branchIds !== undefined && branchIds.length > 0;
    const lines = split ? await this.serviceLines(db, months) : [];
    for (const month of months) {
      const answer = await this.preview.forMonth(db, { month });
      for (const item of answer.items) {
        if (!wanted(item.employee.id)) continue;
        const figures = figuresOf(month, item.employee.id);
        const part = split ? this.branchShare(item, lines, branchIds ?? []) : null;
        figures.commissionable.push(
          part?.commissionable ?? (BigInt(item.commissionable_amount) as Mmk),
        );
        figures.commission.push(part?.commission ?? (BigInt(item.commission_amount) as Mmk));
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

  /** The FINISHED service lines of the whole span, as Calculate reads them (one set of paged statements). */
  private async serviceLines(db: Tx, months: readonly string[]): Promise<SaleServiceLine[]> {
    const first = months[0];
    const last = months.at(-1);
    if (first === undefined || last === undefined) return [];
    const span = { from: monthBounds(`${first}-01`).first, to: monthBounds(`${last}-01`).last };
    const cutoff = this.clock.now();
    return readAllPages(
      (cursor) =>
        this.registry.sales.serviceLines(db, { ...span, cursor, limit: PAYROLL_PAGE, cutoff }),
      'payroll service lines',
    );
  }

  /**
   * The part of one preview item that falls on the listed branches: the item's lines (its employee, its assignment's
   * branch when it has one, the days of its window, a net base above 0) share the item's commission in proportion to
   * their base, largest remainder — the lines add up to the item exactly.
   */
  private branchShare(
    item: CommissionPreviewItem,
    lines: readonly SaleServiceLine[],
    branchIds: readonly string[],
  ): { commissionable: Mmk; commission: Mmk } {
    const own = lines
      .filter(
        (line) =>
          line.employee_id === item.employee.id &&
          (item.branch_id === null ||
            item.branch_id === undefined ||
            line.branch_id === item.branch_id) &&
          line.business_date >= item.window_from &&
          line.business_date <= item.window_to,
      )
      .map((line) => ({
        branch_id: line.branch_id,
        sale_item_id: line.sale_item_id,
        business_date: line.business_date,
        base_amount: subtractMoney(line.line_total_amount as Mmk, line.refunded_amount as Mmk),
      }))
      .filter((line) => line.base_amount > 0n);
    const shares = earnLineCommissions(BigInt(item.commission_amount), own);
    const chosen = own.flatMap((line, index) =>
      branchIds.includes(line.branch_id)
        ? [{ base: line.base_amount, share: shares[index] ?? 0n }]
        : [],
    );
    return {
      commissionable: sumMoney(chosen.map((line) => line.base)),
      commission: sumMoney(chosen.map((line) => line.share as Mmk)),
    };
  }
}
