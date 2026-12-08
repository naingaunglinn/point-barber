import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  ExpenseSource,
  MovementType,
  type Purchase,
  type PurchasePost as PurchasePostBody,
  PurchaseStatus,
  branchRoom,
  businessDateOf,
  moneyToWire,
  toMmtIso,
} from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import type { GrantSet } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { Expenses } from '../../finance/index.js';
import { Audit } from '../../platform/index.js';
import { PurchasesRepository } from '../repositories/purchases.repository.js';
import { StockLedger } from '../stock/stock-ledger.js';
import { PurchaseChecks, assertFresh, invalidTransition } from './purchase-checks.js';
import { PurchaseDtos, valuesOf } from './purchase-dtos.js';
import { PURCHASE_POSTED, STOCK_PURCHASE_POSTED, branchIdsOf } from './purchase-notifier.js';
import { previousMonthWarning, subtotalsByBranch, sumOf } from './purchase-rules.js';
import { PURCHASE_ENTITY, PURCHASE_POST, PurchaseWrites } from './purchase-writes.js';

// P6.PUR.07 — post (add-purchases design D3 · D7 · P6-RULE-02 · P6-RULE-08 · P6-RULE-12 · F-P6-03 · F-P7-04 / 05 ·
// owner D1 – D3 · research E4). One transaction, READ COMMITTED; the purchase row `FOR UPDATE` first, every check
// after it, one expense per branch whose subtotal is above 0, the header, and last the stock — the level rows
// are locked inside `StockLedger.post`, after everything else (the one lock order). A refusal throws inside
// `run()`, which rolls back the expense inserts too. Post takes no day lock (D-FIN-06 — stock is not in the cash
// closing) and writes no cash-drawer row (owner D1: the drawer cash is a Cash Out, recorded in Stock).

@Injectable()
export class PurchasePost {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly repository: PurchasesRepository,
    private readonly checks: PurchaseChecks,
    private readonly writes: PurchaseWrites,
    private readonly dtos: PurchaseDtos,
    private readonly expenses: Expenses,
    private readonly ledger: StockLedger,
    private readonly audit: Audit,
    private readonly clock: Clock,
    private readonly events: DomainEvents,
  ) {}

  post(id: string, body: PurchasePostBody, actor: Actor, grants: GrantSet): Promise<Purchase> {
    return this.runner.run(async (tx) => {
      const stored = await this.writes.lock(tx, id);
      // Idempotent by state (P6-RULE-12): a POSTED purchase answers its current state, whatever the body says.
      if (stored.status === PurchaseStatus.POSTED) {
        this.audit.skip();
        return this.dtos.detail(tx, stored, grants, {
          expenseIds: await this.expenses.forPurchase(tx, id),
        });
      }
      if (stored.status !== PurchaseStatus.DRAFT) throw invalidTransition(stored);
      const lines = await this.repository.items(tx, id);
      const total = sumOf(lines.map(valuesOf));
      // The reviewed total before the reviewed version: a line change also bumps `updated_at` (reading 4).
      if (BigInt(body.expected_total_amount) !== total) {
        throw new ProblemException(ErrorCode.TOTAL_CHANGED, 409, {
          context: { total_amount: moneyToWire(total) },
        });
      }
      assertFresh(stored.updated_at, body.expected_updated_at);
      await this.checks.products(
        tx,
        lines.map((line) => line.product_id),
      );
      if (stored.supplier_id !== null) await this.checks.supplier(tx, stored.supplier_id);
      this.checks.date(stored.purchased_at);

      const at = this.clock.now();
      const date = businessDateOf(stored.business_date);
      const expenseIds = new Map<string, string>();
      for (const subtotal of subtotalsByBranch(lines.map(valuesOf))) {
        if (subtotal.total === 0n) continue;
        const expense = await this.expenses.createAuto(tx, {
          source: ExpenseSource.PURCHASE,
          purchase_id: id,
          branch_id: subtotal.branch_id,
          amount: subtotal.total,
          expense_date: date,
          actor,
        });
        expenseIds.set(subtotal.branch_id, expense.id);
      }
      await this.repository.update(tx, id, {
        status: PurchaseStatus.POSTED,
        posted_at: at,
        posted_by_user_id: actor.user_id,
        total_amount: total,
        updated_at: at,
      });
      const posted = await this.repository.find(tx, id);
      if (posted === null) throw new Error(`purchase ${id} vanished inside its own transaction`);
      // Last: the stock. One PURCHASE_IN per line at the purchase date (F-P6-03).
      const result = await this.ledger.post(
        tx,
        actor.user_id,
        lines.map((line) => ({
          branch_id: line.branch_id,
          product_id: line.product_id,
          movement_type: MovementType.PURCHASE_IN,
          quantity_delta: line.quantity,
          ref: { purchase_item_id: line.id },
          occurred_at: stored.purchased_at,
        })),
      );
      // After the commit: the realtime event to the branch rooms of the lines (ids only — ADR-008 · RT-11 = B) and, for
      // `PurchaseNotifier`, the in-process event that tells the drafter (D10). A refusal above never reaches here.
      const branchIds = branchIdsOf(lines);
      this.events.collect({
        name: STOCK_PURCHASE_POSTED,
        rooms: branchIds.map(branchRoom),
        payload: { purchase_id: id, branch_ids: branchIds },
      });
      this.events.collect({
        name: PURCHASE_POSTED,
        payload: {
          purchase_id: id,
          branch_ids: branchIds,
          line_count: lines.length,
          actor_user_id: actor.user_id,
          created_by_user_id: stored.created_by_user_id,
        },
      });
      await this.audit.emit({
        action: PURCHASE_POST,
        entity_type: PURCHASE_ENTITY,
        entity_id: id,
        before: { status: stored.status },
        after: { status: posted.status, posted_at: toMmtIso(at), total_amount: moneyToWire(total) },
      });
      return this.dtos.detail(tx, posted, grants, {
        expenseIds,
        warnings: [...result.warnings, ...previousMonthWarning(stored.purchased_at, at)],
      });
    });
  }
}
