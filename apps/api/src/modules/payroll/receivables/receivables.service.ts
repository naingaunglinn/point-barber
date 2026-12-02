import { Injectable } from '@nestjs/common';
import {
  EmployeeReceivableStatus,
  EmployeeStatus,
  ErrorCode,
  type Mmk,
  type ReceivableCreate,
  type ReceivableUpdate,
  type RepaymentCreate,
  moneyFromWire,
  moneyToWire,
  toDate,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { PeopleDirectory } from '../../people/index.js';
import { Audit, Idempotency } from '../../platform/index.js';
import { receivableEvents } from './events/receivable-events.js';
import { ReceivableReads } from './receivable-reads.js';
import { ReceivableRecipients } from './receivable-recipients.js';
import { ReceivablesRepository, type ReceivableRow } from './receivables.repository.js';

// The writes of a receivable (design D1 · D4 · D5 · P5-RULE-11). `payroll` is the only creator of
// `employee_receivables` rows. Every write on an existing row takes the row lock first, then checks
// (CG-DB-06); none takes the day lock or the payroll lock.

/** The audit actions of the endpoints (their @Audited lists name the same constants — D2). */
export const RECEIVABLE_ISSUE = 'receivable.issue';
export const RECEIVABLE_UPDATE = 'receivable.update';
export const RECEIVABLE_REPAY = 'receivable.repay';

const ENTITY = 'employee_receivables';

/** What `issue` takes on both paths (P5-RULE-11): the drawer path adds `cash_out_id`, the request path a key. */
export interface IssueInput {
  readonly employee_id: string;
  readonly kind: number;
  readonly principal_amount: Mmk;
  readonly installment_amount?: Mmk | null;
  readonly repayment_start_date?: string | null;
  readonly reason?: string | null;
  readonly issued_at?: Date | null;
  readonly cash_out_id?: string | null;
  readonly client_request_id?: string | null;
}

type Change = Partial<Record<'installment_amount' | 'repayment_start_date' | 'reason', unknown>>;

const wire = (amount: Mmk | null): number | null => (amount === null ? null : moneyToWire(amount));
const optionalMoney = (amount: number | null | undefined): Mmk | null | undefined =>
  amount === undefined || amount === null ? amount : moneyFromWire(amount);

@Injectable()
export class Receivables {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly idempotency: Idempotency,
    private readonly repository: ReceivablesRepository,
    private readonly reads: ReceivableReads,
    private readonly directory: PeopleDirectory,
    private readonly recipients: ReceivableRecipients,
    private readonly audit: Audit,
    private readonly events: DomainEvents,
    private readonly clock: Clock,
  ) {}

  /** P5.RCV.03 — one transaction: the key, the row, the audit row; a replay answers the stored row. */
  issueByKey(
    body: ReceivableCreate,
    key: string,
    actor: string,
  ): Promise<{ replayed: boolean; row: ReceivableRow }> {
    const principal = moneyFromWire(body.principal_amount);
    return this.runner.run((tx) =>
      this.idempotency.run(tx, {
        key,
        find: () => this.repository.findByClientRequestId(tx, key),
        same: (row) =>
          row.employee_id === body.employee_id &&
          row.kind === body.kind &&
          row.principal_amount === principal,
        create: () =>
          this.issue(
            tx,
            {
              employee_id: body.employee_id,
              kind: body.kind,
              principal_amount: principal,
              installment_amount: optionalMoney(body.installment_amount) ?? null,
              repayment_start_date: body.repayment_start_date ?? null,
              reason: body.reason,
              issued_at: body.issued_at == null ? null : toDate(body.issued_at),
              client_request_id: key,
            },
            actor,
          ),
      }),
    );
  }

  /** The one creator of receivables, for both paths (D4): self → status → time → insert → audit → event. */
  async issue(tx: Tx, input: IssueInput, actor: string): Promise<ReceivableRow> {
    const now = this.clock.now();
    this.assertInstalment(input.installment_amount ?? null, input.principal_amount);
    const own = await this.directory.employeeOfUser(actor);
    if (own?.id === input.employee_id) throw new ProblemException(ErrorCode.SELF_ISSUE, 422);
    const status = await this.directory.statusOf(tx, input.employee_id);
    if (status === null) {
      throw new ProblemException(ErrorCode.VALIDATION, 400, {
        errors: [{ field: 'employee_id', code: 'invalid_value' }],
      });
    }
    if (status !== EmployeeStatus.ACTIVE) {
      throw new ProblemException(ErrorCode.EMPLOYEE_INACTIVE, 422);
    }
    const issuedAt = input.issued_at ?? now;
    if (issuedAt.getTime() > now.getTime()) {
      throw new ProblemException(ErrorCode.DATE_IN_FUTURE, 422);
    }

    const reason = input.reason?.trim() ?? '';
    const row = await this.repository.insert(tx, {
      id: uuidV7(now.getTime()),
      client_request_id: input.client_request_id ?? null,
      employee_id: input.employee_id,
      kind: input.kind,
      principal_amount: input.principal_amount,
      installment_amount: input.installment_amount ?? null,
      repayment_start_date: input.repayment_start_date ?? null,
      issued_at: issuedAt,
      issued_by_user_id: actor,
      cash_out_id: input.cash_out_id ?? null,
      reason: reason === '' ? null : reason,
      now,
    });
    await this.audit.emit({
      action: RECEIVABLE_ISSUE,
      entity_type: ENTITY,
      entity_id: row.id,
      employee_id: row.employee_id,
      after: {
        employee_id: row.employee_id,
        kind: row.kind,
        principal_amount: moneyToWire(row.principal_amount),
        installment_amount: wire(row.installment_amount),
        repayment_start_date: row.repayment_start_date,
        cash_out_id: row.cash_out_id,
        status: row.status,
      },
      reason: row.reason,
    });
    await this.announce(tx, row);
    return row;
  }

  /** P5.RCV.04 — D5 step 1 after the shape of the body: lock → self → stale → status → note → instalment. */
  update(id: string, body: ReceivableUpdate, actor: string): Promise<ReceivableRow> {
    return this.runner.run(async (tx) => {
      const row = await this.lockedOther(tx, id, actor);
      if (toDate(body.expected_updated_at).getTime() !== row.updated_at.getTime()) {
        throw new ProblemException(ErrorCode.CONFLICT, 409);
      }
      this.assertActive(row);
      if (body.reason !== undefined && row.cash_out_id !== null) {
        throw new ProblemException(ErrorCode.CASH_OUT_LINKED, 409, {
          context: { cash_out_id: row.cash_out_id },
        });
      }
      const installment = optionalMoney(body.installment_amount);
      if (installment !== undefined) this.assertInstalment(installment, row.principal_amount);

      // Only what differs is written; nothing differing writes no row and no audit row (API-IDEM-04).
      const change = {
        ...(installment !== undefined && installment !== row.installment_amount
          ? { installment_amount: installment }
          : {}),
        ...(body.repayment_start_date !== undefined &&
        body.repayment_start_date !== row.repayment_start_date
          ? { repayment_start_date: body.repayment_start_date }
          : {}),
        ...(body.reason !== undefined && body.reason !== row.reason ? { reason: body.reason } : {}),
      };
      if (Object.keys(change).length === 0) {
        this.audit.skip();
        return row;
      }
      const updated = await this.repository.update(tx, id, { ...change, now: this.clock.now() });
      await this.audit.emit({
        action: RECEIVABLE_UPDATE,
        entity_type: ENTITY,
        entity_id: id,
        employee_id: row.employee_id,
        before: shapeOf(row, change),
        after: shapeOf(updated, change),
      });
      await this.announce(tx, updated);
      return updated;
    });
  }

  /** P5.RCV.05 — D5 step 2: key → row lock → self → status → time → balance under the lock → insert → settle. */
  repay(
    id: string,
    body: RepaymentCreate,
    key: string,
    actor: string,
  ): Promise<{ replayed: boolean; row: ReceivableRow }> {
    const amount = moneyFromWire(body.amount);
    return this.runner.run(async (tx) => {
      const { replayed } = await this.idempotency.run(tx, {
        key,
        find: () => this.repository.findRepaymentByKey(tx, key),
        same: (repayment) => repayment.employee_receivable_id === id && repayment.amount === amount,
        create: async () => {
          await this.record(tx, id, amount, body, key, actor);
          return { employee_receivable_id: id, amount };
        },
      });
      const row = await this.repository.findById(id, tx);
      if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      return { replayed, row };
    });
  }

  private async record(
    tx: Tx,
    id: string,
    amount: Mmk,
    body: RepaymentCreate,
    key: string,
    actor: string,
  ): Promise<void> {
    const row = await this.lockedOther(tx, id, actor);
    this.assertActive(row);
    const now = this.clock.now();
    const receivedAt = body.received_at == null ? now : toDate(body.received_at);
    if (receivedAt.getTime() > now.getTime()) {
      throw new ProblemException(ErrorCode.DATE_IN_FUTURE, 422);
    }

    const balance = await this.balanceOf(tx, row);
    if (amount > balance) {
      throw new ProblemException(ErrorCode.REPAYMENT_EXCEEDS_BALANCE, 422, {
        context: { balance_amount: moneyToWire(balance) },
      });
    }
    await this.repository.insertRepayment(tx, {
      id: uuidV7(now.getTime()),
      client_request_id: key,
      employee_receivable_id: id,
      amount,
      received_at: receivedAt,
      received_by_user_id: actor,
      note: body.note ?? null,
      now,
    });
    // SETTLED only when the repayment rows add up to the principal; a balance of 0 with a pending
    // line leaves the receivable ACTIVE (owner PF3).
    const sums = (await this.repository.sums(tx, [id])).get(id);
    const settled = sums !== undefined && sums.repaid_amount === row.principal_amount;
    const updated = await this.repository.update(tx, id, {
      ...(settled ? { status: EmployeeReceivableStatus.SETTLED, settled_at: now } : {}),
      now,
    });
    await this.audit.emit({
      action: RECEIVABLE_REPAY,
      entity_type: ENTITY,
      entity_id: id,
      employee_id: row.employee_id,
      after: { amount: moneyToWire(amount), status: updated.status },
      reason: body.note ?? null,
    });
    await this.announce(tx, updated);
  }

  /** The balance under the row lock (D3) — `ReceivableReads` is the one definition. */
  private async balanceOf(tx: Tx, row: ReceivableRow): Promise<Mmk> {
    const sums = (await this.repository.sums(tx, [row.id])).get(row.id);
    if (sums === undefined) throw new Error('ReceivablesRepository.sums returned no row for an id');
    return this.reads.balanceOf(row.id, row.principal_amount, row.status, sums).balance_amount;
  }

  /** The row `FOR UPDATE`, then the self-action check (D5 step 0): nothing is written for the caller's own. */
  private async lockedOther(tx: Tx, id: string, actor: string): Promise<ReceivableRow> {
    const row = await this.repository.findForUpdate(tx, id);
    if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    const own = await this.directory.employeeOfUser(actor);
    if (own?.id === row.employee_id) throw new ProblemException(ErrorCode.SELF_ACTION, 422);
    return row;
  }

  private assertActive(row: ReceivableRow): void {
    if (row.status !== EmployeeReceivableStatus.ACTIVE) {
      throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409, {
        context: { status: row.status },
      });
    }
  }

  /** `1 ≤ installment ≤ principal` on both paths, so the DB CHECK is never the first line (D4). */
  private assertInstalment(installment: Mmk | null, principal: Mmk): void {
    if (installment === null) return;
    const code = installment < 1n ? 'too_small' : installment > principal ? 'too_big' : null;
    if (code === null) return;
    throw new ProblemException(ErrorCode.VALIDATION, 400, {
      errors: [{ field: 'installment_amount', code }],
    });
  }

  /** `receivable.changed` after commit, to the employee's user and the pay-data holders (D9). */
  private async announce(tx: Tx, row: ReceivableRow): Promise<void> {
    const userIds = await this.recipients.userIds(tx, row.employee_id);
    this.events.collect(receivableEvents.changed(row, userIds));
  }
}

/** The members a change touched, as JSON (money as integers) for the audit row's before / after. */
function shapeOf(row: ReceivableRow, change: Change): Record<string, unknown> {
  const all = {
    installment_amount: wire(row.installment_amount),
    repayment_start_date: row.repayment_start_date,
    reason: row.reason,
  };
  return Object.fromEntries(Object.entries(all).filter(([name]) => name in change));
}
