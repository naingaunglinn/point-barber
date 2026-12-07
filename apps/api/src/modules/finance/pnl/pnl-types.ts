import type { BusinessDate, Mmk, PnlScopeLevel } from '@point/shared';

import type { CashOutOrigin } from '../ports/cash-out-dates-port.js';

// The inputs of the pure P&L rules (add-pnl design D3 · D4 · D5): what the repository's grouped statements hand
// to `pnl-rules.ts` and `pnl-lines.ts`. Money is `Mmk` inside; the DTO members are numbers (`moneyToWire`).

/** `PnlScope`: the company, or the branches asked combined (D4). Ids are de-duplicated and sorted ascending. */
export type PnlScope =
  | { readonly level: typeof PnlScopeLevel.COMPANY }
  | { readonly level: typeof PnlScopeLevel.BRANCHES; readonly branch_ids: readonly string[] };

/** The category columns a P&L line shows and is ordered by (PS4: `sort_order`, `name_mm`, `id`). */
export interface CategoryColumns {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly sort_order: number;
  readonly system_code: number | null;
}

/**
 * Statement (a) of design D3: the counted expenses of one category. `month_amount` / `month_rows` are the sum and
 * the number of the rows whose `source` is not 6; `reversal_amount` is the sum of the source 6 rows (≤ 0).
 */
export interface ExpenseGroup {
  readonly category: CategoryColumns;
  readonly month_amount: Mmk;
  readonly month_rows: number;
  readonly reversal_amount: Mmk;
}

/** Statement (b): one source 6 row, its category and the cash out its original expense came from. */
export interface ReversalRow {
  readonly id: string;
  readonly category_id: string;
  readonly expense_date: BusinessDate;
  /** Negative (P7-RULE-11). */
  readonly amount: Mmk;
  /** `expenses.cash_out_id` of the original expense; null when the original names none. */
  readonly cash_out_id: string | null;
}

/** Statement (c): the counted manual incomes of one category (`amount` ≥ 0). */
export interface IncomeGroup {
  readonly category: CategoryColumns;
  readonly amount: Mmk;
}

/** Statement (d): the PENDING rows of the month, already without private salary rows (D3). */
export interface PendingTotal {
  readonly count: number;
  readonly amount: Mmk;
}

/** The five completeness members with the amounts the notes need (D6). */
export interface PnlCompleteness {
  readonly days_not_closed: number;
  readonly payroll_finalized: boolean;
  readonly pending_expenses: PendingTotal;
  readonly pending_incomes: PendingTotal;
  readonly outstanding_must_return_amount: Mmk;
}

/** What `composeExpenseLines` needs besides the rows: the month, the caller's flag and the scope (drill-down). */
export interface LineContext {
  readonly from: BusinessDate;
  readonly to: BusinessDate;
  readonly scope: PnlScope;
  /** True when the caller holds company-scope `payroll.view` (D4). */
  readonly salary_detail: boolean;
}

export type CashOutOrigins = ReadonlyMap<string, CashOutOrigin>;
