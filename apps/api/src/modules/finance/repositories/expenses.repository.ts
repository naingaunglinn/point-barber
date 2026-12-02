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
}
