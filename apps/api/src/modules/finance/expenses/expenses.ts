import { Injectable } from '@nestjs/common';
import { type BusinessDate, ExpenseSource, type Mmk, negateMoney } from '@point/shared';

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

/** The cash-out expense an EXPENSE cash out writes (P7-RULE-09 step 4 · F-P7-04). */
export interface PostCashOutInput {
  readonly cash_out_id: string;
  readonly branch_id: string;
  /** The reason's current `expense_category_id` (owner N1 = A: also when the category is off or archived). */
  readonly category_id: string;
  readonly amount: Mmk;
  readonly business_date: BusinessDate;
  readonly note: string | null;
  readonly actor_user_id: string;
}

/** What `replaceCashOut` writes in place of the live row (P7-RULE-10). */
export interface ReplaceCashOutInput {
  readonly cash_out_id: string;
  readonly editor_user_id: string;
  readonly edit_reason: string;
  readonly next: Omit<PostCashOutInput, 'cash_out_id' | 'actor_user_id'>;
}

/** The month-end conversion expense of a must-return cash out (P7-RULE-12). */
export interface PostMustReturnInput {
  readonly cash_out_id: string;
  readonly branch_id: string;
  readonly category_id: string;
  readonly amount: Mmk;
  /** The last day of the cash out's month. */
  readonly expense_date: BusinessDate;
  /** The cash out's recorder: `requested_by` = `approved_by`. */
  readonly recorded_by_user_id: string;
}

/** The reversal of a return against a converted cash out (P7-RULE-11 · OPEN-25). */
export interface PostCashReturnReversalInput {
  readonly cash_return_id: string;
  readonly cash_out_id: string;
  /** The returned amount, above 0; the row stores its negative. */
  readonly amount: Mmk;
  readonly expense_date: BusinessDate;
  readonly receiver_user_id: string;
}

interface DrawerRow {
  readonly source: ExpenseSource;
  readonly cash_out_id: string | null;
  readonly cash_return_id: string | null;
  readonly original_expense_id: string | null;
  readonly branch_id: string;
  readonly category_id: string;
  readonly amount: Mmk;
  readonly expense_date: BusinessDate;
  readonly description_mm: string | null;
  readonly actor_user_id: string;
}

const dateColumn = (date: BusinessDate): Date => new Date(`${date}T00:00:00Z`);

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
    this.announce(row, 'created');
    return row;
  }

  /** One APPROVED source-2 expense for an EXPENSE cash out (P7-RULE-09 step 4); the caller holds the cash-out row. */
  async postCashOut(tx: Tx, input: PostCashOutInput): Promise<ExpenseRow> {
    const row = await this.insertDrawer(tx, {
      source: ExpenseSource.CASH_OUT,
      cash_out_id: input.cash_out_id,
      cash_return_id: null,
      original_expense_id: null,
      branch_id: input.branch_id,
      category_id: input.category_id,
      amount: input.amount,
      expense_date: input.business_date,
      description_mm: input.note,
      actor_user_id: input.actor_user_id,
    });
    this.announce(row, 'created');
    return row;
  }

  /**
   * The cash out was edited (P7-RULE-10): the live row is soft-deleted ("Cash out edited — <reason>") and a new
   * one is inserted, so exactly one live row keeps the `cash_out_id`. One `deleted` and one `created` event.
   */
  async replaceCashOut(tx: Tx, input: ReplaceCashOutInput): Promise<ExpenseRow> {
    const live = await this.repository.liveForCashOut(tx, input.cash_out_id);
    if (live === null) throw new Error('Expenses.replaceCashOut: the cash out has no live expense');
    await this.remove(tx, live, input.editor_user_id, `Cash out edited — ${input.edit_reason}`);
    return this.postCashOut(tx, {
      cash_out_id: input.cash_out_id,
      actor_user_id: input.editor_user_id,
      ...input.next,
    });
  }

  /** Soft-deletes the live expense of a cancelled cash out; null when it has none (types 2 – 4). */
  async deleteForCashOut(
    tx: Tx,
    cashOutId: string,
    actorUserId: string,
    reason: string,
  ): Promise<ExpenseRow | null> {
    const live = await this.repository.liveForCashOut(tx, cashOutId);
    if (live === null) return null;
    return this.remove(tx, live, actorUserId, `Cash out cancelled — ${reason}`);
  }

  /** The live expense of each cash out of the list: its id and source (2 = the cash out's, 5 = its conversion). */
  async liveForCashOuts(
    db: Tx,
    cashOutIds: readonly string[],
  ): Promise<
    ReadonlyMap<
      string,
      { readonly id: string; readonly source: number; readonly category_id: string }
    >
  > {
    if (cashOutIds.length === 0) return new Map();
    const rows = await this.repository.liveForCashOuts(db, cashOutIds);
    return new Map(
      rows.flatMap((row) =>
        row.cash_out_id === null
          ? []
          : [
              [
                row.cash_out_id,
                { id: row.id, source: row.source, category_id: row.category_id },
              ] as const,
            ],
      ),
    );
  }

  /** The live reversal expense of each cash return that has one, by return id (the `CashReturn` DTO). */
  async reversalsOf(
    db: Tx,
    cashReturnIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    if (cashReturnIds.length === 0) return new Map();
    const rows = await this.repository.liveForCashReturns(db, cashReturnIds);
    return new Map(
      rows.flatMap((row) =>
        row.cash_return_id === null ? [] : [[row.cash_return_id, row.id] as const],
      ),
    );
  }

  /** The live reversal expense of each cash return that has one, by return id (the `CashReturn` DTO). */
  async reversalsOf(
    db: Tx,
    cashReturnIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    if (cashReturnIds.length === 0) return new Map();
    const rows = await this.repository.liveForCashReturns(db, cashReturnIds);
    return new Map(
      rows.flatMap((row) =>
        row.cash_return_id === null ? [] : [[row.cash_return_id, row.id] as const],
      ),
    );
  }

  /** The month-end conversion: one APPROVED source-5 expense in the reason's current category (P7-RULE-12). */
  async postMustReturn(tx: Tx, input: PostMustReturnInput): Promise<ExpenseRow> {
    const row = await this.insertDrawer(tx, {
      source: ExpenseSource.MUST_RETURN_AUTO,
      cash_out_id: input.cash_out_id,
      cash_return_id: null,
      original_expense_id: null,
      branch_id: input.branch_id,
      category_id: input.category_id,
      amount: input.amount,
      expense_date: input.expense_date,
      description_mm: null,
      actor_user_id: input.recorded_by_user_id,
    });
    this.announce(row, 'created');
    return row;
  }

  /**
   * The negative source-6 row of a return against a converted cash out: category and branch are the
   * conversion expense's (P7-RULE-11 — also when the cash entered another drawer).
   */
  async postCashReturnReversal(tx: Tx, input: PostCashReturnReversalInput): Promise<ExpenseRow> {
    if (input.amount <= 0n) {
      throw new Error('Expenses.postCashReturnReversal: the amount must be above 0');
    }
    const conversion = await this.repository.liveForCashOut(tx, input.cash_out_id);
    if (conversion?.source !== ExpenseSource.MUST_RETURN_AUTO || conversion.branch_id === null) {
      throw new Error('Expenses.postCashReturnReversal: the cash out has no conversion expense');
    }
    const row = await this.insertDrawer(tx, {
      source: ExpenseSource.CASH_RETURN_REVERSAL,
      cash_out_id: null,
      cash_return_id: input.cash_return_id,
      original_expense_id: conversion.id,
      branch_id: conversion.branch_id,
      category_id: conversion.category_id,
      amount: negateMoney(input.amount),
      expense_date: input.expense_date,
      description_mm: null,
      actor_user_id: input.receiver_user_id,
    });
    this.announce(row, 'created');
    return row;
  }

  /** Soft-deletes the reversal of a cancelled return; null when the return had none. */
  async deleteReversal(
    tx: Tx,
    cashReturnId: string,
    actorUserId: string,
    reason: string,
  ): Promise<ExpenseRow | null> {
    const live = await this.repository.liveForCashReturn(tx, cashReturnId);
    if (live === null) return null;
    return this.remove(tx, live, actorUserId, `Cash return cancelled — ${reason}`);
  }

  private async insertDrawer(tx: Tx, row: DrawerRow): Promise<ExpenseRow> {
    const at = this.clock.now();
    return this.repository.insertDrawerExpense(tx, {
      id: uuidV7(at.getTime()),
      company_id: await this.company.id(tx),
      ...row,
      expense_date: dateColumn(row.expense_date),
      at,
    });
  }

  private async remove(tx: Tx, row: ExpenseRow, by: string, reason: string): Promise<ExpenseRow> {
    const deleted = await this.repository.softDelete(tx, row.id, {
      by,
      reason,
      at: this.clock.now(),
    });
    this.announce(deleted, 'deleted');
    return deleted;
  }

  /** `expense.updated` to the branch room of the row: ids and status only — no amount, no text (P7-RULE-19 · RT-11 = B). */
  private announce(row: ExpenseRow, change: 'created' | 'edited' | 'deleted'): void {
    this.events.collect({
      name: 'expense.updated',
      payload: {
        expense_id: row.id,
        branch_id: row.branch_id,
        status: row.status,
        source: row.source,
        change,
      },
      rooms: row.branch_id === null ? [] : [`branch:${row.branch_id}`],
    });
  }

  /** The live expense of each branch of a purchase, by branch id (a posted purchase's links — P6.PUR.03). */
  async forPurchase(db: Tx, purchaseId: string): Promise<ReadonlyMap<string, string>> {
    const rows = await this.repository.livePurchaseExpenses(db, purchaseId);
    return new Map(
      rows.flatMap((row) => (row.branch_id === null ? [] : [[row.branch_id, row.id] as const])),
    );
  }
}
