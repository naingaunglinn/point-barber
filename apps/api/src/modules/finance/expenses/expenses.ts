import { Injectable } from '@nestjs/common';
import { ExpenseSource, ExpenseStatus, type Mmk } from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { CurrentCompany } from '../../people/index.js';
import { PurchaseLabelsRegistry } from '../ports/purchase-labels-port.js';
import { type ExpenseRow, ExpensesRepository } from '../repositories/expenses.repository.js';

// `Expenses.createAuto` (add-expenses-incomes design D9 · P7-RULE-15 · P6-RULE-08 · F-P7-04 / 05): the one writer of
// an automatic expense of source 4. The locked text omits the transaction; as every cross-module write here, `tx`
// leads (recorded reading 1). It takes no lock of its own (the poster holds the purchase row — D3 of add-purchases),
// writes no app audit row (the `expenses` trigger records the insert — D-AUD-02, D10) and collects `expense.updated`.

/** `expense_categories.system_code` of "Product purchase" (D-FIN-02 · `ExpenseCategorySystemCode.PRODUCT_PURCHASE`). */
const PRODUCT_PURCHASE_SYSTEM_CODE = 2;

export interface CreateAutoInput {
  readonly source: typeof ExpenseSource.PURCHASE;
  readonly purchase_id: string;
  readonly branch_id: string;
  /** Whole MMK, above 0 (the DB requires it — a 0 branch writes no expense). */
  readonly amount: Mmk;
  /** The purchase's `business_date`, `YYYY-MM-DD`. */
  readonly expense_date: string;
  readonly actor: Actor;
}

/** "Purchase <invoice> — <supplier>", each part left out when the purchase has none (P7-RULE-15). */
export function purchaseDescription(labels: {
  invoice_reference: string | null;
  supplier_name: string | null;
}): string {
  const head =
    labels.invoice_reference === null ? 'Purchase' : `Purchase ${labels.invoice_reference}`;
  return labels.supplier_name === null ? head : `${head} — ${labels.supplier_name}`;
}

@Injectable()
export class Expenses {
  constructor(
    private readonly repository: ExpensesRepository,
    private readonly labels: PurchaseLabelsRegistry,
    private readonly company: CurrentCompany,
    private readonly events: DomainEvents,
    private readonly clock: Clock,
  ) {}

  /**
   * One APPROVED expense of source 4 for (purchase, branch). The live row of the pair, when there is one, is
   * returned instead of inserted (the unique `expenses_one_per_purchase_br`). A caller's bad input is a bug (500).
   */
  async createAuto(tx: Tx, input: CreateAutoInput): Promise<ExpenseRow> {
    if (input.amount <= 0n) throw new Error('Expenses.createAuto: the amount must be above 0');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.expense_date)) {
      throw new Error('Expenses.createAuto: expense_date must be a YYYY-MM-DD date');
    }
    const existing = await this.repository.livePurchaseExpense(
      tx,
      input.purchase_id,
      input.branch_id,
    );
    if (existing !== null) return existing;
    const companyId = await this.company.id(tx);
    const category = await this.repository.systemCategory(
      tx,
      companyId,
      PRODUCT_PURCHASE_SYSTEM_CODE,
    );
    if (category === null)
      throw new Error('the system expense category "Product purchase" is missing');
    const description = purchaseDescription(
      await this.labels.labels.describe(tx, input.purchase_id),
    );
    const at = this.clock.now();
    const row = await this.repository.insertAuto(tx, {
      id: uuidV7(at.getTime()),
      company_id: companyId,
      branch_id: input.branch_id,
      category_id: category.id,
      source: ExpenseSource.PURCHASE,
      amount: input.amount,
      expense_date: new Date(`${input.expense_date}T00:00:00Z`),
      description_mm: description,
      purchase_id: input.purchase_id,
      actor_user_id: input.actor.user_id,
      at,
    });
    // Ids and status only — no amount, no text (P7-RULE-19 · RT-11 = B).
    this.events.collect({
      name: 'expense.updated',
      payload: {
        expense_id: row.id,
        branch_id: row.branch_id,
        status: ExpenseStatus.APPROVED,
        source: ExpenseSource.PURCHASE,
        change: 'created',
      },
      rooms: [`branch:${input.branch_id}`],
    });
    return row;
  }

  /** The live expense of each branch of a purchase, by branch id (a posted purchase's links — P6.PUR.03). */
  async forPurchase(db: Tx, purchaseId: string): Promise<ReadonlyMap<string, string>> {
    const rows = await this.repository.livePurchaseExpenses(db, purchaseId);
    return new Map(
      rows.flatMap((row) => (row.branch_id === null ? [] : [[row.branch_id, row.id] as const])),
    );
  }
}
