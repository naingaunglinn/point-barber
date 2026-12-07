import {
  ExpenseCategorySystemCode,
  ExpenseStatus,
  type Drilldown,
  ManualIncomeStatus,
  type Mmk,
  PnlDrilldownPath,
  type PnlExpenseLine,
  PnlExpenseRowKind,
  type PnlExpenseRow,
  type PnlIncomeLine,
  type PnlReport,
  PnlScopeLevel,
  moneyToWire,
  negateMoney,
  sumMoney,
} from '@point/shared';

import {
  composeNotes,
  composeRevenue,
  completenessMember,
  monthRange,
  netOf,
} from './pnl-rules.js';
import type { RevenueFigures } from '../ports/pnl-ports.js';
import type {
  CashOutOrigins,
  CategoryColumns,
  ExpenseGroup,
  IncomeGroup,
  LineContext,
  PnlCompleteness,
  PnlScope,
  ReversalRow,
} from './pnl-types.js';

// The line builders of the P&L (add-pnl design D3 · D5 · tasks 1.7 – 1.8): the expense lines with their `rows`,
// the manual-income lines, and the report. Pure — no I/O, no clock; the grouped statements of the repository and
// the ports hand in their results.

/** PS4: the master order — `sort_order`, then `name_mm`, then `id`. */
function byMasterOrder(a: CategoryColumns, b: CategoryColumns): number {
  if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
  if (a.name_mm !== b.name_mm) return a.name_mm < b.name_mm ? -1 : 1;
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  return 0;
}

/** The `system_code` of a category as the contract's 1 | 2 | 3 | null (D-DB-03). */
function systemCodeOf(code: number | null): 1 | 2 | 3 | null {
  if (code === ExpenseCategorySystemCode.SALARY) return ExpenseCategorySystemCode.SALARY;
  if (code === ExpenseCategorySystemCode.PRODUCT_PURCHASE) {
    return ExpenseCategorySystemCode.PRODUCT_PURCHASE;
  }
  if (code === ExpenseCategorySystemCode.HOME_SERVICE_TRANSPORT) {
    return ExpenseCategorySystemCode.HOME_SERVICE_TRANSPORT;
  }
  return null;
}

/**
 * `{ path, query }` of a line (reading 20): `{ from, to, category_id, status: 2 }` plus `branch_id` (an array) for a
 * branch P&L, none for the company P&L.
 */
function drilldownOf(
  path: PnlDrilldownPath,
  status: number,
  categoryId: string,
  context: LineContext,
): Drilldown {
  return {
    path,
    query: {
      from: context.from,
      to: context.to,
      category_id: categoryId,
      status,
      ...(context.scope.level === PnlScopeLevel.BRANCHES
        ? { branch_id: [...context.scope.branch_ids] }
        : {}),
    },
  };
}

function thisMonthRow(amount: Mmk): PnlExpenseRow {
  return {
    kind: PnlExpenseRowKind.THIS_MONTH,
    label: null,
    original_date: null,
    original_amount: null,
    amount: moneyToWire(amount),
  };
}

export interface ComposedExpenses {
  readonly lines: PnlExpenseLine[];
  /** `expenses_total_amount`: the sum of the lines — may be negative. */
  readonly total_amount: Mmk;
  /** Minus the sum of the month's reversal rows (≥ 0): the `amount` of the `reversals_included` note. */
  readonly reversals_amount: Mmk;
}

/**
 * The expense lines (P7-RULE-17 · reading 12 · 18): every category with a counted row, in the master order; one
 * `this_month` row for the non-reversal rows, then one `returned` row for each reversal row with the date and
 * amount of the cash out that was taken. SALARY is one line for everybody: one `this_month` row, a drill-down only
 * for a company-scope payroll viewer.
 */
export function composeExpenseLines(
  groups: readonly ExpenseGroup[],
  reversals: readonly ReversalRow[],
  origins: CashOutOrigins,
  context: LineContext,
): ComposedExpenses {
  const lines = [...groups]
    .sort((a, b) => byMasterOrder(a.category, b.category))
    .map((group): PnlExpenseLine => {
      const amount = sumMoney([group.month_amount, group.reversal_amount]);
      const code = systemCodeOf(group.category.system_code);
      const isSalary = code === ExpenseCategorySystemCode.SALARY;
      const rows: PnlExpenseRow[] = isSalary
        ? [thisMonthRow(amount)]
        : [
            ...(group.month_rows > 0 ? [thisMonthRow(group.month_amount)] : []),
            ...reversals
              .filter((row) => row.category_id === group.category.id)
              .sort(byDateThenId)
              .map((row): PnlExpenseRow => {
                const origin = row.cash_out_id === null ? undefined : origins.get(row.cash_out_id);
                return {
                  kind: PnlExpenseRowKind.RETURNED,
                  label: null,
                  original_date: origin?.business_date ?? null,
                  original_amount: origin === undefined ? null : moneyToWire(origin.amount),
                  amount: moneyToWire(row.amount),
                };
              }),
          ];
      return {
        category: {
          id: group.category.id,
          name_mm: group.category.name_mm,
          name_en: group.category.name_en,
          system_code: code,
        },
        system_code: code,
        amount: moneyToWire(amount),
        salary_detail_available: isSalary && context.salary_detail,
        rows,
        drilldown:
          isSalary && !context.salary_detail
            ? null
            : drilldownOf(
                PnlDrilldownPath.EXPENSES,
                ExpenseStatus.APPROVED,
                group.category.id,
                context,
              ),
      };
    });
  const total = sumMoney(
    groups.map((group) => sumMoney([group.month_amount, group.reversal_amount])),
  );
  return {
    lines,
    total_amount: total,
    reversals_amount: negateMoney(sumMoney(reversals.map((row) => row.amount))),
  };
}

function byDateThenId(a: ReversalRow, b: ReversalRow): number {
  if (a.expense_date !== b.expense_date) return a.expense_date < b.expense_date ? -1 : 1;
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  return 0;
}

/** The manual-income lines: every category with a counted row, in the master order, each with its drill-down. */
export function composeIncomeLines(
  groups: readonly IncomeGroup[],
  context: LineContext,
): PnlIncomeLine[] {
  return [...groups]
    .sort((a, b) => byMasterOrder(a.category, b.category))
    .map((group) => ({
      category: {
        id: group.category.id,
        name_mm: group.category.name_mm,
        name_en: group.category.name_en,
      },
      amount: moneyToWire(group.amount),
      drilldown: drilldownOf(
        PnlDrilldownPath.MANUAL_INCOMES,
        ManualIncomeStatus.APPROVED,
        group.category.id,
        context,
      ),
    }));
}

/** Everything `composeReport` adds up: the results of the reads of one snapshot. */
export interface ReportInput {
  readonly month: string;
  readonly scope: PnlScope;
  readonly salary_detail: boolean;
  readonly sales: RevenueFigures;
  readonly income_groups: readonly IncomeGroup[];
  readonly expense_groups: readonly ExpenseGroup[];
  readonly reversals: readonly ReversalRow[];
  readonly origins: CashOutOrigins;
  readonly completeness: PnlCompleteness;
  /** The clock's now with `+06:30` (reading 8). */
  readonly generated_at: string;
}

/** The `PnlReport` of P7.PNL.01: the arithmetic of "Revenue, expenses and net", the notes and the completeness. */
export function composeReport(input: ReportInput): PnlReport {
  const { from, to } = monthRange(input.month);
  const context: LineContext = { from, to, scope: input.scope, salary_detail: input.salary_detail };
  const revenue = composeRevenue(input.sales, input.income_groups);
  const expenses = composeExpenseLines(
    input.expense_groups,
    input.reversals,
    input.origins,
    context,
  );
  return {
    month: input.month,
    from,
    to,
    scope: {
      level: input.scope.level,
      branch_ids: input.scope.level === PnlScopeLevel.BRANCHES ? [...input.scope.branch_ids] : [],
    },
    revenue: {
      services_amount: moneyToWire(revenue.services_amount),
      products_amount: moneyToWire(revenue.products_amount),
      transport_amount: moneyToWire(revenue.transport_amount),
      service_charge_amount: moneyToWire(revenue.service_charge_amount),
      refunds_amount: moneyToWire(revenue.refunds_amount),
      sales_net_amount: moneyToWire(revenue.sales_net_amount),
      manual_incomes: composeIncomeLines(input.income_groups, context),
      manual_incomes_amount: moneyToWire(revenue.manual_incomes_amount),
      total_amount: moneyToWire(revenue.total_amount),
    },
    expenses: expenses.lines,
    expenses_total_amount: moneyToWire(expenses.total_amount),
    net_amount: moneyToWire(netOf(revenue.total_amount, expenses.total_amount)),
    notes: composeNotes(input.completeness, expenses.reversals_amount),
    completeness: completenessMember(input.completeness),
    generated_at: input.generated_at,
  };
}
