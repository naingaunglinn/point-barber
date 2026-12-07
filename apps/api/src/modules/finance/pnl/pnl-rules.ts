import {
  type BusinessDate,
  type Mmk,
  PNL_TREND_MAX_MONTHS,
  type PnlNote,
  PnlNoteCode,
  type PnlReport,
  listMonths,
  monthBounds,
  moneyToWire,
  subtractMoney,
  sumMoney,
} from '@point/shared';

import type { RevenueFigures } from '../ports/pnl-ports.js';
import type { IncomeGroup, PnlCompleteness } from './pnl-types.js';

// The pure rules of the P&L (add-pnl design D5 · tasks 1.5 – 1.6 · CG-TEST-02 · CG-TIME-05): no I/O, no clock — the
// controller passes today in. The line builders are in `pnl-lines.ts`.

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

function assertMonth(month: string): void {
  if (!MONTH.test(month)) throw new RangeError(`Not a month YYYY-MM: ${month}`);
}

/** The first and the last day of a Myanmar calendar month, also for the current month (proposal reading 2). */
export function monthRange(month: string): { from: BusinessDate; to: BusinessDate } {
  assertMonth(month);
  const { first, last } = monthBounds(`${month}-01`);
  return { from: first, to: last };
}

/** A month whose first day is after today (MMT) is in the future; the current month is not (P7.PNL.01). */
export function isFutureMonth(month: string, today: BusinessDate): boolean {
  return monthRange(month).from > today;
}

/**
 * The months from `from` to `to`, both included, ascending. An inverted range is empty (proposal reading 7); more
 * than `PNL_TREND_MAX_MONTHS` throws a `RangeError` that the service maps to 422 `range_too_long` (ADR-015 item 2).
 */
export function monthsBetween(from: string, to: string): string[] {
  const months = listMonths(from, to);
  if (months.length > PNL_TREND_MAX_MONTHS) {
    throw new RangeError(`${months.length} months is more than ${PNL_TREND_MAX_MONTHS}`);
  }
  return months;
}

/** `PnlReport.revenue`: the sales members as `SalesRevenue` gave them, the manual incomes, and the two totals. */
export interface ComposedRevenue {
  readonly services_amount: Mmk;
  readonly products_amount: Mmk;
  readonly transport_amount: Mmk;
  readonly service_charge_amount: Mmk;
  readonly refunds_amount: Mmk;
  readonly sales_net_amount: Mmk;
  readonly manual_incomes_amount: Mmk;
  /** `sales_net_amount + manual_incomes_amount` — may be negative. */
  readonly total_amount: Mmk;
}

/** The identities of "Revenue, expenses and net": total = sales net + incomes (tax is in no member). */
export function composeRevenue(
  sales: RevenueFigures,
  incomes: readonly IncomeGroup[],
): ComposedRevenue {
  const manual = sumMoney(incomes.map((income) => income.amount));
  return {
    services_amount: sales.services_amount,
    products_amount: sales.products_amount,
    transport_amount: sales.transport_amount,
    service_charge_amount: sales.service_charge_amount,
    refunds_amount: sales.refunds_amount,
    sales_net_amount: sales.sales_net_amount,
    manual_incomes_amount: manual,
    total_amount: sumMoney([sales.sales_net_amount, manual]),
  };
}

/** `net_amount = revenue.total_amount − expenses_total_amount` — negative when the month lost money. */
export function netOf(revenueTotal: Mmk, expensesTotal: Mmk): Mmk {
  return subtractMoney(revenueTotal, expensesTotal);
}

/**
 * The notes in their one order (P7-RULE-17): each present exactly when its value is above 0 (`payroll_not_finalized`
 * when the payroll is not finalized). `reversals_amount` is minus the sum of the reversal rows (reading 13).
 */
export function composeNotes(completeness: PnlCompleteness, reversalsAmount: Mmk): PnlNote[] {
  const notes: PnlNote[] = [];
  if (reversalsAmount > 0n) {
    notes.push({
      code: PnlNoteCode.REVERSALS_INCLUDED,
      params: { amount: moneyToWire(reversalsAmount) },
    });
  }
  if (completeness.days_not_closed > 0) {
    notes.push({
      code: PnlNoteCode.DAYS_NOT_CLOSED,
      params: { count: completeness.days_not_closed },
    });
  }
  if (!completeness.payroll_finalized) notes.push({ code: PnlNoteCode.PAYROLL_NOT_FINALIZED });
  if (completeness.pending_expenses.count > 0) {
    notes.push({
      code: PnlNoteCode.PENDING_EXPENSES,
      params: {
        count: completeness.pending_expenses.count,
        amount: moneyToWire(completeness.pending_expenses.amount),
      },
    });
  }
  if (completeness.pending_incomes.count > 0) {
    notes.push({
      code: PnlNoteCode.PENDING_INCOMES,
      params: {
        count: completeness.pending_incomes.count,
        amount: moneyToWire(completeness.pending_incomes.amount),
      },
    });
  }
  if (completeness.outstanding_must_return_amount > 0n) {
    notes.push({
      code: PnlNoteCode.OUTSTANDING_MUST_RETURN,
      params: { amount: moneyToWire(completeness.outstanding_must_return_amount) },
    });
  }
  return notes;
}

/** The `completeness` member of the report: the counts and the flag, without the amounts of the notes. */
export function completenessMember(completeness: PnlCompleteness): PnlReport['completeness'] {
  return {
    days_not_closed: completeness.days_not_closed,
    payroll_finalized: completeness.payroll_finalized,
    pending_expenses: completeness.pending_expenses.count,
    pending_incomes: completeness.pending_incomes.count,
    outstanding_must_return_amount: moneyToWire(completeness.outstanding_must_return_amount),
  };
}
