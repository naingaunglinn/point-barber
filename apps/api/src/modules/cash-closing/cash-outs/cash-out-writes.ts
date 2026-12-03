import { Injectable } from '@nestjs/common';
import {
  CashOutAccountingType,
  type CashOutCreate,
  ErrorCode,
  businessDateOf,
  moneyFromWire,
  toDate,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner, type Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { Expenses } from '../../finance/index.js';
import { PeopleDirectory } from '../../people/index.js';
import { Audit, Idempotency } from '../../platform/index.js';
import { DayLock } from '../day-lock/day-lock.js';
import { ReceivableLedgerRegistry } from '../ports/receivable-ledger.js';
import { CashOutReasons } from '../reasons/cash-out-reasons.js';
import { type CashOutRow, CashOutsRepository } from '../repositories/cash-outs.repository.js';
import { fieldsByType } from '../rules/cash-out-rules.js';

// The writes of a cash out (design D4 · D5 · D6 · P7-RULE-09). `cash-closing` is the only creator of `cash_outs`
// rows. This part holds the create; edit and cancel come with the next part.

export const CASH_OUT_CREATE = 'cash_out.create';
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
    private readonly reasons: CashOutReasons,
    private readonly expenses: Expenses,
    private readonly ledger: ReceivableLedgerRegistry,
    private readonly directory: PeopleDirectory,
    private readonly dayLock: DayLock,
    private readonly audit: Audit,
    private readonly clock: Clock,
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
    if (verdict.error === 'taker_required') {
      throw new ProblemException(ErrorCode.TAKER_REQUIRED, 422);
    }
    throw new ProblemException(ErrorCode.VALIDATION, 400, {
      errors: [{ field: verdict.field, code: 'invalid_value' }],
    });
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
