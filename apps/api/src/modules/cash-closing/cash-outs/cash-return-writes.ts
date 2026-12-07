import { Injectable } from '@nestjs/common';
import {
  CashOutAccountingType,
  type CashReturnCreate,
  ErrorCode,
  type Mmk,
  businessDateOf,
  moneyFromWire,
  moneyToWire,
  sumMoney,
  toDate,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { Expenses } from '../../finance/index.js';
import { Audit, Idempotency } from '../../platform/index.js';
import { CASH_OUT_CANCEL_NOTICE } from '../events/cash-out-notifier.js';
import { cashEvents } from '../events/cash-events.js';
import { DayLock } from '../day-lock/day-lock.js';
import { type CashOutRow, CashOutsRepository } from '../repositories/cash-outs.repository.js';
import { CashReturnsRepository } from '../repositories/cash-returns.repository.js';
import { outstandingAmount } from '../rules/cash-out-rules.js';

// The writes of a cash return (design D4 · D8 · P7-RULE-11): the create here, the cancel next to it. The permission is
// `cashout.return` on the RETURNING branch (the body's, else the cash out's), decided in the handler (design D2).

export const CASH_RETURN_CREATE = 'cash_return.create';
export const CASH_RETURN_CANCEL = 'cash_return.cancel';

const dateColumn = (date: string): Date => new Date(`${date}T00:00:00Z`);

export interface CreatedReturn {
  readonly replayed: boolean;
  /** The cash out after the write, read again. */
  readonly cash_out: CashOutRow;
  readonly reversal_expense_id: string | null;
}

@Injectable()
export class CashReturnWrites {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly idempotency: Idempotency,
    private readonly outs: CashOutsRepository,
    private readonly returns: CashReturnsRepository,
    private readonly expenses: Expenses,
    private readonly dayLock: DayLock,
    private readonly audit: Audit,
    private readonly clock: Clock,
    private readonly events: DomainEvents,
  ) {}

  /** P7.CRT.02 — key, day lock of the returning branch-day, cash out `FOR UPDATE`, checks, insert, settle, reversal. */
  async create(
    cashOutId: string,
    body: CashReturnCreate,
    key: string,
    actorUserId: string,
  ): Promise<CreatedReturn> {
    const now = this.clock.now();
    const returnedAt = body.returned_at === undefined ? now : toDate(body.returned_at);
    // After now: before any lock (spec "A return time in the future").
    if (returnedAt.getTime() > now.getTime()) {
      throw new ProblemException(ErrorCode.DATE_IN_FUTURE, 422);
    }
    const amount = moneyFromWire(body.amount);
    const businessDate = businessDateOf(returnedAt);

    return this.runner.run(async (tx) => {
      const target = await this.outs.byId(tx, cashOutId);
      if (target === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      // Handler policy `cashout.return`: the returning branch only, so cash can come back into another drawer.
      const branchId = body.branch_id ?? target.branch_id;
      if (RequestContext.current()?.grants?.covers('cashout.return', branchId) !== true) {
        throw new ProblemException(ErrorCode.FORBIDDEN, 403, {
          context: { required: 'cashout.return' },
        });
      }
      let reversalId: string | null = null;
      const { replayed, row } = await this.idempotency.run(tx, {
        key,
        find: () => this.returns.byClientRequestId(tx, key),
        same: (stored) => stored.cash_out_id === cashOutId && stored.amount === amount,
        create: async () => {
          await this.dayLock.assertOpen(tx, branchId, businessDate);
          const out = await this.outs.lockForUpdate(tx, cashOutId);
          if (out === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
          if (out.accounting_type !== CashOutAccountingType.MUST_RETURN) {
            throw new ProblemException(ErrorCode.NOT_MUST_RETURN, 422);
          }
          if (out.cancelled_at !== null) {
            throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409);
          }
          const returned =
            (await this.returns.sumActiveReturns(tx, [cashOutId])).get(cashOutId) ?? 0n;
          const outstanding = outstandingAmount(
            {
              accounting_type: CashOutAccountingType.MUST_RETURN,
              amount: out.amount as Mmk,
              cancelled_at: null,
            },
            returned as Mmk,
          );
          if (amount > outstanding) {
            throw new ProblemException(ErrorCode.RETURN_EXCEEDS_OUTSTANDING, 422, {
              context: { outstanding_amount: moneyToWire(outstanding) },
            });
          }
          const stored = await this.returns.insert(tx, {
            id: uuidV7(now.getTime()),
            client_request_id: key,
            cash_out_id: cashOutId,
            branch_id: branchId,
            amount,
            returned_at: returnedAt,
            business_date: dateColumn(businessDate),
            received_by_user_id: actorUserId,
            note: body.note ?? null,
            created_at: now,
          });
          const settled = sumMoney([returned as Mmk, amount]) === out.amount;
          const after = settled
            ? await this.outs.update(tx, cashOutId, { settled_at: returnedAt })
            : out;
          if (out.converted_expense_at !== null) {
            // Already charged to expense: the negative row keeps the two months netting to 0 (P7-RULE-11).
            reversalId = (
              await this.expenses.postCashReturnReversal(tx, {
                cash_return_id: stored.id,
                cash_out_id: cashOutId,
                amount,
                expense_date: businessDate,
                receiver_user_id: actorUserId,
              })
            ).id;
          }
          await this.audit.emit({
            action: CASH_RETURN_CREATE,
            entity_type: 'cash_returns',
            entity_id: stored.id,
            branch_id: branchId,
            after: { cash_out_id: cashOutId, branch_id: branchId, business_date: businessDate },
          });
          this.events.collect(cashEvents.returnCreated(stored, out.branch_id));
          this.events.collect(cashEvents.updated(after));
          return stored;
        },
      });
      if (replayed)
        reversalId = (await this.expenses.reversalsOf(tx, [row.id])).get(row.id) ?? null;
      const cashOut = await this.outs.byId(tx, cashOutId);
      if (cashOut === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      return { replayed, cash_out: cashOut, reversal_expense_id: reversalId };
    });
  }

  /**
   * P7.CRT.03 — cancel a return with a reason. Order: the return read with no lock → the day lock of the returning
   * branch-day → the cash out, then the return `FOR UPDATE` → already cancelled (200) → a converted cash out whose
   * return has no reversal (409, R2-5) → the cancel columns → the reversal soft-deleted → `settled_at` cleared.
   */
  async cancel(returnId: string, reason: string, actorUserId: string): Promise<CashOutRow> {
    return this.runner.run(async (tx) => {
      const read = await this.returns.byId(tx, returnId);
      if (read === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      await this.dayLock.assertOpen(tx, read.branch_id, businessDateOf(read.business_date));
      const out = await this.outs.lockForUpdate(tx, read.cash_out_id);
      const ret = await this.returns.lockForUpdate(tx, returnId);
      if (out === null || ret === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      if (ret.cancelled_at !== null) {
        this.audit.skip();
        return out;
      }
      const note = reason.trim();
      const reversal = (await this.expenses.reversalsOf(tx, [returnId])).get(returnId);
      if (out.converted_expense_at !== null && reversal === undefined) {
        const conversion = (await this.expenses.liveForCashOuts(tx, [out.id])).get(out.id);
        throw new ProblemException(ErrorCode.CASH_OUT_CONVERTED, 409, {
          context: { expense_id: conversion?.id ?? null },
        });
      }
      await this.returns.cancel(tx, returnId, {
        user_id: actorUserId,
        reason: note,
        at: this.clock.now(),
      });
      if (reversal !== undefined) {
        await this.expenses.deleteReversal(tx, returnId, actorUserId, note);
      }
      const left = (await this.returns.sumActiveReturns(tx, [out.id])).get(out.id) ?? 0n;
      const reopened =
        out.settled_at !== null && left < out.amount
          ? await this.outs.update(tx, out.id, { settled_at: null })
          : out;
      await this.audit.emit({
        action: CASH_RETURN_CANCEL,
        entity_type: 'cash_returns',
        entity_id: returnId,
        branch_id: ret.branch_id,
        reason: note,
      });
      this.events.collect(cashEvents.returnCancelled(ret, out.branch_id));
      this.events.collect(cashEvents.updated(reopened));
      this.events.collect({
        name: CASH_OUT_CANCEL_NOTICE,
        payload: {
          kind: 'return',
          cash_out_id: out.id,
          cash_return_id: returnId,
          branch_id: ret.branch_id,
          accounting_type: out.accounting_type,
          amount: moneyToWire(ret.amount as Mmk),
          business_date: businessDateOf(ret.business_date),
          actor_user_id: actorUserId,
        },
      });
      return reopened;
    });
  }
}
