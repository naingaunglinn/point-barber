import { Injectable } from '@nestjs/common';
import {
  type BusinessDate,
  ExpenseSource,
  ExpenseStatus,
  PnlScopeLevel,
  moneyFromWire,
} from '@point/shared';

import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { ExpenseGroup, PnlScope, ReversalRow } from './pnl-types.js';

// The expense reads of the P&L (add-pnl design D3 · tasks 3.1 – 3.4 · P7-RULE-15 · P7-RULE-17 · CG-DB-09): grouped
// statements over `expenses` joined to `expense_categories`, never one statement per category, branch, day or row.
// Counted rows are the APPROVED, undeleted ones of the month's `expense_date` (never the day they were posted), of
// every `source`; the six sources differ only in `source <> 6` (the month's own rows) and `source = 6` (the
// reversal rows). Served by the partial index `expenses_pnl (company_id, expense_date, branch_id) WHERE status = 2
// AND deleted_at IS NULL`.

export interface ExpenseRange {
  readonly company_id: string;
  readonly from: BusinessDate;
  readonly to: BusinessDate;
}

/** The reach filter (design D3): the company's rows, company-wide ones included; or the branches asked, never `branch_id` NULL. */
function reach(scope: PnlScope, companyId: string): Prisma.Sql {
  return scope.level === PnlScopeLevel.COMPANY
    ? Prisma.sql`e.company_id = ${companyId}::uuid`
    : Prisma.sql`e.company_id = ${companyId}::uuid AND e.branch_id = ANY(${[...scope.branch_ids]}::uuid[])`;
}

const counted = (range: ExpenseRange, scope: PnlScope): Prisma.Sql => Prisma.sql`
  e.status = ${ExpenseStatus.APPROVED} AND e.deleted_at IS NULL
  AND e.expense_date BETWEEN ${range.from}::date AND ${range.to}::date
  AND ${reach(scope, range.company_id)}`;

interface GroupRow {
  readonly category_id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly system_code: number | null;
  readonly sort_order: number;
  readonly month_amount: bigint;
  readonly month_rows: bigint;
  readonly reversal_amount: bigint;
}

interface ReversalSqlRow {
  readonly id: string;
  readonly category_id: string;
  readonly expense_date: string;
  readonly amount: bigint;
  readonly cash_out_id: string | null;
}

@Injectable()
export class PnlRepository {
  /** Statement (a): the counted expenses by category, in the master order (`sort_order`, `name_mm`, `id`). */
  async expensesByCategory(db: Tx, scope: PnlScope, range: ExpenseRange): Promise<ExpenseGroup[]> {
    const rows = await db.$queryRaw<GroupRow[]>`
      SELECT e.category_id::text AS category_id, c.name_mm, c.name_en, c.system_code::int AS system_code,
        c.sort_order::int AS sort_order,
        COALESCE(SUM(e.amount) FILTER (WHERE e.source <> ${ExpenseSource.CASH_RETURN_REVERSAL}), 0)::bigint AS month_amount,
        COUNT(*) FILTER (WHERE e.source <> ${ExpenseSource.CASH_RETURN_REVERSAL})::bigint AS month_rows,
        COALESCE(SUM(e.amount) FILTER (WHERE e.source = ${ExpenseSource.CASH_RETURN_REVERSAL}), 0)::bigint AS reversal_amount
      FROM expenses e
      JOIN expense_categories c ON c.id = e.category_id
      WHERE ${counted(range, scope)}
      GROUP BY e.category_id, c.name_mm, c.name_en, c.system_code, c.sort_order
      ORDER BY c.sort_order, c.name_mm, e.category_id`;
    return rows.map((row) => ({
      category: {
        id: row.category_id,
        name_mm: row.name_mm,
        name_en: row.name_en,
        sort_order: row.sort_order,
        system_code: row.system_code,
      },
      month_amount: moneyFromWire(Number(row.month_amount)),
      month_rows: Number(row.month_rows),
      reversal_amount: moneyFromWire(Number(row.reversal_amount)),
    }));
  }

  /**
   * Statement (b): the month's source 6 rows with the `cash_out_id` of the expense each one reverses, one bounded read
   * (`READ_ROW_CEILING + 1`, `assertWithinCeiling` — a month over the ceiling fails loudly, it is never cut), in
   * `expense_date`, `id` order. The branch is the reversal row's own, which is the branch of the expense it reverses
   * (P7-RULE-11).
   */
  async reversalRows(db: Tx, scope: PnlScope, range: ExpenseRange): Promise<ReversalRow[]> {
    const rows = await db.$queryRaw<ReversalSqlRow[]>`
      SELECT e.id::text AS id, e.category_id::text AS category_id,
        to_char(e.expense_date, 'YYYY-MM-DD') AS expense_date, e.amount::bigint AS amount,
        o.cash_out_id::text AS cash_out_id
      FROM expenses e
      LEFT JOIN expenses o ON o.id = e.original_expense_id
      WHERE ${counted(range, scope)} AND e.source = ${ExpenseSource.CASH_RETURN_REVERSAL}
      ORDER BY e.expense_date, e.id
      LIMIT ${READ_ROW_CEILING + 1}`;
    return assertWithinCeiling(rows, 'pnl reversal rows').map((row) => ({
      id: row.id,
      category_id: row.category_id,
      expense_date: row.expense_date,
      amount: moneyFromWire(Number(row.amount)),
      cash_out_id: row.cash_out_id,
    }));
  }
}
