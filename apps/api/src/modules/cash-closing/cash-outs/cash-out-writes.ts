import { Injectable } from '@nestjs/common';
import {
  CashOutAccountingType,
  type CashOutCreate,
  type CashOutUpdate,
  ErrorCode,
  type Mmk,
  businessDateOf,
  moneyFromWire,
  moneyToWire,
  sumMoney,
  toDate,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner, type Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { Expenses } from '../../finance/index.js';
import { PeopleDirectory } from '../../people/index.js';
import { Audit, Idempotency } from '../../platform/index.js';
import { CASH_OUT_CANCEL_NOTICE } from '../events/cash-out-notifier.js';
import { cashEvents } from '../events/cash-events.js';
import { DayLock } from '../day-lock/day-lock.js';
import { ReceivableLedgerRegistry } from '../ports/receivable-ledger.js';
import { CashOutReasons } from '../reasons/cash-out-reasons.js';
import { type CashOutRow, CashOutsRepository } from '../repositories/cash-outs.repository.js';
import { CashReturnsRepository } from '../repositories/cash-returns.repository.js';
import { type FieldsVerdict, fieldsByType } from '../rules/cash-out-rules.js';

// The writes of a cash out (design D4 · D5 · D6 · D8 · P7-RULE-09 · P7-RULE-10). `cash-closing` is the only creator
// of `cash_outs` rows: the create, the edit of the four types and the cancel.

export const CASH_OUT_CREATE = 'cash_out.create';
export const CASH_OUT_UPDATE = 'cash_out.update';
export const CASH_OUT_CANCEL = 'cash_out.cancel';
/** An advance's edit and cancel also write the receivable's audit row through the ledger (design D13). */
export const RECEIVABLE_UPDATE_AUDIT = 'receivable.update';
export const RECEIVABLE_CANCEL_AUDIT = 'receivable.cancel';
/** A type 2 create also writes the receivable's audit row through the ledger (design D13). */
export const RECEIVABLE_ISSUE_AUDIT = 'receivable.issue';

const dateColumn = (date: string): Date => new Date(`${date}T00:00:00Z`);

export interface CreatedCashOut {
  readonly replayed: boolean;
  readonly row: CashOutRow;
  readonly receivable_id: string | null;
  readonly expense_id: string | null;
}

@Injectable()
export class CashOutWrites {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly idempotency: Idempotency,
    private readonly repository: CashOutsRepository,
    private readonly returns: CashReturnsRepository,
    private readonly reasons: CashOutReasons,
    private readonly expenses: Expenses,
    private readonly ledger: ReceivableLedgerRegistry,
    private readonly directory: PeopleDirectory,
    private readonly dayLock: DayLock,
    private readonly audit: Audit,
    private readonly clock: Clock,
    private readonly events: DomainEvents,
  ) {}

  /** P7.CSO.03 — one transaction: key, day lock, reason, fields, insert, the type's effect, the audit row. */
  async create(body: CashOutCreate, key: string, actorUserId: string): Promise<CreatedCashOut> {
    const now = this.clock.now();
    const occurredAt = body.occurred_at === undefined ? now : toDate(body.occurred_at);
    // After now: before any lock (spec "The time of a cash out ...").
    if (occurredAt.getTime() > now.getTime()) {
      throw new ProblemException(ErrorCode.DATE_IN_FUTURE, 422);
    }
    const amount = moneyFromWire(body.amount);
    const businessDate = businessDateOf(occurredAt);

    return this.runner.run(async (tx) => {
      let receivableId: string | null = null;
      let expenseId: string | null = null;
      const { replayed, row } = await this.idempotency.run(tx, {
        key,
        find: () => this.repository.byClientRequestId(tx, key),
        same: (stored) =>
          stored.branch_id === body.branch_id &&
          stored.reason_id === body.reason_id &&
          stored.amount === amount,
        create: async () => {
          await this.dayLock.assertOpen(tx, body.branch_id, businessDate);
          const reason = await this.reasons.activeReason(tx, body.reason_id);
          if (reason === null) {
            throw new ProblemException(ErrorCode.VALIDATION, 400, {
              errors: [{ field: 'reason_id', code: 'invalid_value' }],
            });
          }
          const type = reason.accounting_type as CashOutAccountingType;
          if (type === CashOutAccountingType.EMPLOYEE_BALANCE) this.assertMayIssue();
          const taker = await this.fields(tx, type, body);
          const mustReturn = type === CashOutAccountingType.MUST_RETURN;
          const stored = await this.repository.insert(tx, {
            id: uuidV7(now.getTime()),
            client_request_id: key,
            branch_id: body.branch_id,
            reason_id: reason.id,
            accounting_type: type,
            amount,
            note: body.note ?? null,
            taken_by_user_id: mustReturn ? taker.user_id : null,
            taken_by_name: taker.name,
            expected_return_date:
              mustReturn && body.expected_return_date != null
                ? dateColumn(body.expected_return_date)
                : null,
            employee_id:
              type === CashOutAccountingType.EMPLOYEE_BALANCE ? (body.employee_id ?? null) : null,
            occurred_at: occurredAt,
            business_date: dateColumn(businessDate),
            recorded_by_user_id: actorUserId,
            created_at: now,
          });
          if (type === CashOutAccountingType.EXPENSE) {
            if (reason.expense_category_id === null) {
              throw new Error('an EXPENSE reason without its expense category');
            }
            const expense = await this.expenses.postCashOut(tx, {
              cash_out_id: stored.id,
              branch_id: stored.branch_id,
              category_id: reason.expense_category_id,
              amount,
              business_date: businessDate,
              note: stored.note,
              actor_user_id: actorUserId,
            });
            expenseId = expense.id;
          } else if (type === CashOutAccountingType.EMPLOYEE_BALANCE) {
            receivableId = await this.issueAdvance(
              tx,
              stored,
              reason.receivable_kind,
              body,
              actorUserId,
            );
          }
          await this.audit.emit({
            action: CASH_OUT_CREATE,
            entity_type: 'cash_outs',
            entity_id: stored.id,
            branch_id: stored.branch_id,
            after: {
              branch_id: stored.branch_id,
              reason_id: stored.reason_id,
              accounting_type: stored.accounting_type,
              business_date: businessDate,
            },
          });
          this.events.collect(cashEvents.created(stored));
          return stored;
        },
      });
      if (replayed && row.accounting_type === CashOutAccountingType.EXPENSE) {
        expenseId = (await this.expenses.liveForCashOuts(tx, [row.id])).get(row.id)?.id ?? null;
      }
      if (replayed && row.accounting_type === CashOutAccountingType.EMPLOYEE_BALANCE) {
        receivableId = (await this.ledger.ledger.idsForCashOuts(tx, [row.id])).get(row.id) ?? null;
      }
      return { replayed, row, receivable_id: receivableId, expense_id: expenseId };
    });
  }

  /**
   * P7.CSO.05 — edit before the day is closed, with a reason (design D4 · D8). Order: the row read with no lock → the
   * day lock of the stored date, then of the new date when it differs (ascending) → the row `FOR UPDATE`, read again
   * (a moved branch or date is 409 `conflict`) → the state checks → the new reason → the update → the expense
   * (type 1) or the ledger (type 2). A staff advance changes only its note and its time within the date (D8).
   */
  async edit(id: string, body: CashOutUpdate, actorUserId: string): Promise<CashOutRow> {
    const now = this.clock.now();
    const occurredAt = body.occurred_at === undefined ? null : toDate(body.occurred_at);
    // After now: before any lock (spec "A time in the future").
    if (occurredAt !== null && occurredAt.getTime() > now.getTime()) {
      throw new ProblemException(ErrorCode.DATE_IN_FUTURE, 422);
    }
    return this.runner.run(async (tx) => {
      const read = await this.repository.byId(tx, id);
      if (read === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      // The type never changes, so the permission of an advance is decided before any lock.
      if (read.accounting_type === CashOutAccountingType.EMPLOYEE_BALANCE) this.assertMayIssue();
      const storedDate = businessDateOf(read.business_date);
      const newDate = occurredAt === null ? storedDate : businessDateOf(occurredAt);
      for (const date of [...new Set([storedDate, newDate])].sort()) {
        await this.dayLock.assertOpen(tx, read.branch_id, date);
      }
      const row = await this.repository.lockForUpdate(tx, id);
      if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      if (
        row.branch_id !== read.branch_id ||
        row.business_date.getTime() !== read.business_date.getTime()
      ) {
        throw new ProblemException(ErrorCode.CONFLICT, 409);
      }
      if (row.cancelled_at !== null) throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409);
      await this.assertNotConverted(tx, row);
      const type = row.accounting_type as CashOutAccountingType;
      const mustReturn = type === CashOutAccountingType.MUST_RETURN;
      const advance = type === CashOutAccountingType.EMPLOYEE_BALANCE;
      // A must-return edit judges the merged row (D6); the other types judge the members the body names.
      const takerUser =
        body.taken_by_user_id === undefined ? row.taken_by_user_id : body.taken_by_user_id;
      const takerName = body.taken_by_name === undefined ? row.taken_by_name : body.taken_by_name;
      const expected =
        body.expected_return_date === undefined
          ? row.expected_return_date === null
            ? null
            : businessDateOf(row.expected_return_date)
          : body.expected_return_date;
      const members = mustReturn
        ? { taken_by_user_id: takerUser, taken_by_name: takerName, expected_return_date: expected }
        : { ...body, ...(advance ? { employee_id: row.employee_id } : {}) };
      // The stored taker user was usable when it was written; only a user the body names is read again.
      const userUsable =
        takerUser == null
          ? false
          : takerUser === row.taken_by_user_id ||
            (await this.directory.userIsActive(tx, takerUser));
      const verdict = fieldsByType(type, members, userUsable);
      if (!verdict.ok) throw this.refusal(verdict);
      let reasonId = row.reason_id;
      if (body.reason_id !== undefined && body.reason_id !== row.reason_id) {
        const next = await this.reasons.activeReason(tx, body.reason_id);
        if (next === null) {
          throw new ProblemException(ErrorCode.VALIDATION, 400, {
            errors: [{ field: 'reason_id', code: 'invalid_value' }],
          });
        }
        if (next.accounting_type !== row.accounting_type) {
          throw new ProblemException(ErrorCode.REASON_TYPE_CHANGE, 422);
        }
        reasonId = next.id;
      }
      const amount = (body.amount === undefined ? row.amount : moneyFromWire(body.amount)) as Mmk;
      const note = body.note === undefined ? row.note : body.note;
      const at = occurredAt ?? row.occurred_at;
      // An advance keeps its amount, reason and date: `use_cancel` is decided before the ledger is called.
      if (
        advance &&
        (amount !== row.amount || reasonId !== row.reason_id || newDate !== storedDate)
      ) {
        throw new ProblemException(ErrorCode.USE_CANCEL, 422);
      }
      const nextUser = mustReturn && userUsable ? takerUser : null;
      const nextName = mustReturn ? verdict.taken_by_name : null;
      const nextExpected = mustReturn && expected !== null ? dateColumn(expected) : null;
      let settledAt = row.settled_at;
      if (mustReturn) {
        // The active returns against the new amount (D8): below → refused, equal → settled, above → open again.
        const active = await this.returns.liveReturns(tx, [id]);
        const returned = sumMoney(active.map((ret) => ret.amount as Mmk));
        if (amount < returned) {
          throw new ProblemException(ErrorCode.AMOUNT_BELOW_RETURNED, 422, {
            context: { returned_amount: moneyToWire(returned as Mmk) },
          });
        }
        settledAt = returned === amount ? (active.at(-1)?.returned_at ?? null) : null;
      }
      const unchanged =
        amount === row.amount &&
        note === row.note &&
        at.getTime() === row.occurred_at.getTime() &&
        reasonId === row.reason_id &&
        nextUser === row.taken_by_user_id &&
        nextName === row.taken_by_name &&
        nextExpected?.getTime() === row.expected_return_date?.getTime();
      if (unchanged) {
        this.audit.skip();
        return row;
      }
      const updated = await this.repository.update(tx, id, {
        amount,
        note,
        occurred_at: at,
        business_date: dateColumn(newDate),
        reason_id: reasonId,
        ...(mustReturn
          ? {
              taken_by_user_id: nextUser,
              taken_by_name: nextName,
              expected_return_date: nextExpected,
              settled_at: settledAt,
            }
          : {}),
      });
      if (type === CashOutAccountingType.EXPENSE) {
        const reason = await this.reasons.find(tx, reasonId);
        if (reason?.expense_category_id == null) {
          throw new Error('an EXPENSE reason without its expense category');
        }
        const live = (await this.expenses.liveForCashOuts(tx, [id])).get(id);
        // The values of the expense: amount, category (also when the reason's category moved since — N1 = A),
        // date and note.
        if (
          amount !== row.amount ||
          note !== row.note ||
          newDate !== storedDate ||
          live?.category_id !== reason.expense_category_id
        ) {
          await this.expenses.replaceCashOut(tx, {
            cash_out_id: id,
            editor_user_id: actorUserId,
            edit_reason: body.edit_reason,
            next: {
              branch_id: row.branch_id,
              category_id: reason.expense_category_id,
              amount,
              business_date: newDate,
              note,
            },
          });
        }
      }
      const advanceNote = note?.trim() ?? '';
      if (advance && note !== row.note && advanceNote !== '') {
        await this.ledger.ledger.updateReasonForCashOut(
          tx,
          id,
          { reason: advanceNote },
          actorUserId,
        );
      }
      await this.audit.emit({
        action: CASH_OUT_UPDATE,
        entity_type: 'cash_outs',
        entity_id: id,
        branch_id: row.branch_id,
        reason: body.edit_reason,
        before: {
          amount: moneyToWire(row.amount as Mmk),
          note: row.note,
          reason_id: row.reason_id,
          business_date: storedDate,
        },
        after: { amount: moneyToWire(amount), note, reason_id: reasonId, business_date: newDate },
      });
      this.events.collect(cashEvents.updated(updated));
      return updated;
    });
  }

  /**
   * P7.CSO.06 — cancel, never delete (design D4 · D8). Order: the row read with no lock → the day lock of the stored
   * date → the row `FOR UPDATE` → already cancelled (200, nothing written) → returns (409) → converted (409) → the
   * ledger (type 2) or the expense (type 1) → the cancel columns. A ledger refusal rolls the cancel back.
   */
  async cancel(id: string, reason: string, actorUserId: string): Promise<CashOutRow> {
    return this.runner.run(async (tx) => {
      const read = await this.repository.byId(tx, id);
      if (read === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      if (read.accounting_type === CashOutAccountingType.EMPLOYEE_BALANCE) this.assertMayIssue();
      await this.dayLock.assertOpen(tx, read.branch_id, businessDateOf(read.business_date));
      const row = await this.repository.lockForUpdate(tx, id);
      if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      if (
        row.branch_id !== read.branch_id ||
        row.business_date.getTime() !== read.business_date.getTime()
      ) {
        throw new ProblemException(ErrorCode.CONFLICT, 409);
      }
      if (row.cancelled_at !== null) {
        this.audit.skip();
        return row;
      }
      const count = (await this.returns.liveReturns(tx, [id])).length;
      if (count > 0) {
        throw new ProblemException(ErrorCode.CASH_OUT_HAS_RETURNS, 409, { context: { count } });
      }
      await this.assertNotConverted(tx, row);
      const note = reason.trim();
      if (row.accounting_type === CashOutAccountingType.EMPLOYEE_BALANCE) {
        await this.ledger.ledger.cancelForCashOut(tx, id, actorUserId, note);
      } else {
        await this.expenses.deleteForCashOut(tx, id, actorUserId, note);
      }
      const cancelled = await this.repository.cancel(tx, id, {
        user_id: actorUserId,
        reason: note,
        at: this.clock.now(),
      });
      await this.audit.emit({
        action: CASH_OUT_CANCEL,
        entity_type: 'cash_outs',
        entity_id: id,
        branch_id: row.branch_id,
        reason: note,
      });
      this.events.collect(cashEvents.updated(cancelled));
      this.events.collect({
        name: CASH_OUT_CANCEL_NOTICE,
        payload: {
          kind: 'cash_out',
          cash_out_id: id,
          branch_id: row.branch_id,
          accounting_type: row.accounting_type,
          amount: moneyToWire(row.amount as Mmk),
          business_date: businessDateOf(row.business_date),
          actor_user_id: actorUserId,
        },
      });
      return cancelled;
    });
  }

  /** A converted cash out is final: 409 `cash_out_converted` with the conversion expense (edit and cancel). */
  private async assertNotConverted(tx: Tx, row: CashOutRow): Promise<void> {
    if (row.converted_expense_at === null) return;
    const conversion = (await this.expenses.liveForCashOuts(tx, [row.id])).get(row.id);
    throw new ProblemException(ErrorCode.CASH_OUT_CONVERTED, 409, {
      context: { expense_id: conversion?.id ?? null },
    });
  }

  /** The answer of a refused `fieldsByType` verdict (D6): a foreign member is 400, no taker is 422. */
  private refusal(verdict: Extract<FieldsVerdict, { ok: false }>): ProblemException {
    if (verdict.error === 'taker_required')
      return new ProblemException(ErrorCode.TAKER_REQUIRED, 422);
    return new ProblemException(ErrorCode.VALIDATION, 400, {
      errors: [{ field: verdict.field, code: 'invalid_value' }],
    });
  }

  /** Type 2 needs `receivable.issue` at company scope, decided after the reason is read (403 `forbidden`). */
  private assertMayIssue(): void {
    if (RequestContext.current()?.grants?.isCompany('receivable.issue') !== true) {
      throw new ProblemException(ErrorCode.FORBIDDEN, 403, {
        context: { required: 'receivable.issue' },
      });
    }
  }

  /** The members of the type (D6); returns the stored `taken_by_name` (trimmed, or null). */
  private async fields(
    tx: Tx,
    type: CashOutAccountingType,
    body: CashOutCreate,
  ): Promise<{ name: string | null; user_id: string | null }> {
    const takerUserActive =
      body.taken_by_user_id == null
        ? false
        : await this.directory.userIsActive(tx, body.taken_by_user_id);
    const verdict = fieldsByType(type, body, takerUserActive);
    if (verdict.ok) {
      // An unusable user id is never stored: the typed name is the taker (reviewer must-fix).
      return {
        name: verdict.taken_by_name,
        user_id: takerUserActive ? (body.taken_by_user_id ?? null) : null,
      };
    }
    throw this.refusal(verdict);
  }

  /** Type 2: never to oneself, then the ledger; its refusals pass through and roll the cash out back. */
  private async issueAdvance(
    tx: Tx,
    stored: CashOutRow,
    kind: number | null,
    body: CashOutCreate,
    actorUserId: string,
  ): Promise<string> {
    if (stored.employee_id === null || kind === null) {
      throw new Error('a type 2 cash out without its employee or receivable kind');
    }
    const own = await this.directory.employeeOfUser(actorUserId);
    if (own?.id === stored.employee_id) throw new ProblemException(ErrorCode.SELF_ISSUE, 422);
    const note = stored.note?.trim() ?? '';
    const { receivable_id } = await this.ledger.ledger.issueForCashOut(tx, {
      cash_out_id: stored.id,
      employee_id: stored.employee_id,
      kind,
      principal_amount: moneyFromWire(body.amount),
      ...(body.receivable?.installment_amount == null
        ? {}
        : { installment_amount: moneyFromWire(body.receivable.installment_amount) }),
      ...(body.receivable?.repayment_start_date == null
        ? {}
        : { repayment_start_date: body.receivable.repayment_start_date }),
      ...(note === '' ? {} : { reason: note }),
      issued_at: stored.occurred_at,
      actor_user_id: actorUserId,
    });
    return receivable_id;
  }
}
