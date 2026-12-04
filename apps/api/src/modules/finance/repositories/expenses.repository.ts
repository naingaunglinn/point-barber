import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { expenses } from '../../../generated/prisma/client.js';

// The only code that writes `expenses` (add-expenses-incomes design D1 · D9; module-map "Table ownership"): the
// other sources call a `finance` export, not an INSERT of their own. Every write runs inside the caller's
// `TransactionRunner.run`.

export type ExpenseRow = expenses;

/** The row of an automatic expense (sources 2 – 6 never carry a payment method or a request). */
export interface NewAutoExpense {
  readonly id: string;
  readonly company_id: string;
  readonly branch_id: string;
  readonly category_id: string;
  readonly source: number;
  readonly amount: bigint;
  readonly expense_date: Date;
  readonly description_mm: string;
  readonly purchase_id: string;
  readonly actor_user_id: string;
  readonly at: Date;
}

/** A row of source 2 (cash out), 5 (month-end conversion) or 6 (reversal of a return) — add-cash-outs-returns D1. */
export interface NewDrawerExpense {
  readonly id: string;
  readonly company_id: string;
  readonly branch_id: string;
  readonly category_id: string;
  readonly source: number;
  /** Positive for sources 2 and 5, negative for source 6 (`expenses_source_refs_chk`). */
  readonly amount: bigint;
  readonly expense_date: Date;
  readonly description_mm: string | null;
  readonly cash_out_id: string | null;
  readonly cash_return_id: string | null;
  readonly original_expense_id: string | null;
  readonly actor_user_id: string;
  readonly at: Date;
}

@Injectable()
export class ExpensesRepository {
  /** The company's system expense category of a `system_code`, or null when its row is missing. */
  systemCategory(db: Tx, companyId: string, systemCode: number) {
    return db.expense_categories.findFirst({
      where: { company_id: companyId, system_code: systemCode },
      select: { id: true },
    });
  }

  /** The live (not deleted) expense of one purchase at one branch — at most one (`expenses_one_per_purchase_br`). */
  livePurchaseExpense(db: Tx, purchaseId: string, branchId: string): Promise<ExpenseRow | null> {
    return db.expenses.findFirst({
      where: { purchase_id: purchaseId, branch_id: branchId, deleted_at: null },
    });
  }

  /** Every live expense of a purchase (a posted purchase's links — P6.PUR.03). */
  livePurchaseExpenses(db: Tx, purchaseId: string): Promise<ExpenseRow[]> {
    return db.expenses.findMany({ where: { purchase_id: purchaseId, deleted_at: null } });
  }

  /** An APPROVED automatic expense written by its poster: `approved_by` = the actor, `approved_at` = now (D-FIN-03). */
  insertAuto(tx: Tx, row: NewAutoExpense): Promise<ExpenseRow> {
    return tx.expenses.create({
      data: {
        id: row.id,
        company_id: row.company_id,
        branch_id: row.branch_id,
        category_id: row.category_id,
        source: row.source,
        amount: row.amount,
        expense_date: row.expense_date,
        description_mm: row.description_mm,
        status: 2,
        purchase_id: row.purchase_id,
        requested_by_user_id: row.actor_user_id,
        approved_by_user_id: row.actor_user_id,
        approved_at: row.at,
        created_at: row.at,
        updated_at: row.at,
      },
    });
  }

  /** The live source-2 / source-5 expense of one cash out, or null (`expenses_one_per_cash_out`). */
  liveForCashOut(db: Tx, cashOutId: string): Promise<ExpenseRow | null> {
    return db.expenses.findFirst({ where: { cash_out_id: cashOutId, deleted_at: null } });
  }

  /** The live expenses of several cash outs in one statement. */
  liveForCashOuts(db: Tx, cashOutIds: readonly string[]): Promise<ExpenseRow[]> {
    return db.expenses.findMany({
      where: { cash_out_id: { in: [...cashOutIds] }, deleted_at: null },
    });
  }

  /** The live reversals (source 6) of several cash returns in one statement. */
  liveForCashReturns(db: Tx, cashReturnIds: readonly string[]): Promise<ExpenseRow[]> {
    return db.expenses.findMany({
      where: { cash_return_id: { in: [...cashReturnIds] }, deleted_at: null },
    });
  }

  /** The live reversal (source 6) of one cash return, or null (`expenses_one_per_cash_return`). */
  liveForCashReturn(db: Tx, cashReturnId: string): Promise<ExpenseRow | null> {
    return db.expenses.findFirst({ where: { cash_return_id: cashReturnId, deleted_at: null } });
  }

  /** One APPROVED row of source 2, 5 or 6 (`requested_by` = `approved_by`, `paid_via` NULL — D-FIN-03). */
  insertDrawerExpense(tx: Tx, row: NewDrawerExpense): Promise<ExpenseRow> {
    return tx.expenses.create({
      data: {
        id: row.id,
        company_id: row.company_id,
        branch_id: row.branch_id,
        category_id: row.category_id,
        source: row.source,
        amount: row.amount,
        expense_date: row.expense_date,
        description_mm: row.description_mm,
        status: 2,
        cash_out_id: row.cash_out_id,
        cash_return_id: row.cash_return_id,
        original_expense_id: row.original_expense_id,
        requested_by_user_id: row.actor_user_id,
        approved_by_user_id: row.actor_user_id,
        approved_at: row.at,
        created_at: row.at,
        updated_at: row.at,
      },
    });
  }

  /** Soft delete (`expenses_deleted_chk`: by, reason and time together). */
  softDelete(
    tx: Tx,
    id: string,
    deletion: { readonly by: string; readonly reason: string; readonly at: Date },
  ): Promise<ExpenseRow> {
    return tx.expenses.update({
      where: { id },
      data: {
        deleted_at: deletion.at,
        deleted_by_user_id: deletion.by,
        deletion_reason: deletion.reason,
        updated_at: deletion.at,
      },
    });
  }
}
