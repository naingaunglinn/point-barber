import { randomUUID } from 'node:crypto';

import { DailyClosingStatus, ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { type Assignment, assignRole } from '../helpers/roles.js';

// add-cash-outs-returns task 1.8 (design D15) — the test helpers of the cash-out change: a CLOSED
// `daily_closings` row (the one name add-expenses-incomes task 1.9 uses too), the recording fake of the
// receivable ledger (the real one is row 52's), and the "Pay data viewer" role of U Kyaw Zin. Test data only.

const ADMIN_USER = FIXTURE_IDS.users.E001;
const CLOSED_AT_HOUR = 'T21:05:00+06:30';

/**
 * A CLOSED `daily_closings` row for a branch-day (P7-RULE-02): the closer and the close time satisfy
 * `daily_closings_status_fields_chk`; the money columns keep their defaults (0). `closer` is a user id,
 * default U Kyaw Zin. Drives the day lock and the month-end gate before `add-daily-closing` can close a day.
 */
export async function buildClosedDay(
  prisma: PrismaService,
  branchId: string,
  businessDate: string,
  closer: string = ADMIN_USER,
): Promise<{ id: string }> {
  const id = randomUUID();
  await prisma.daily_closings.create({
    data: {
      id,
      branch_id: branchId,
      business_date: new Date(`${businessDate}T00:00:00Z`),
      status: DailyClosingStatus.CLOSED,
      counted_cash_amount: 0n,
      closed_at: new Date(`${businessDate}${CLOSED_AT_HOUR}`),
      closed_by_user_id: closer,
    },
  });
  return { id };
}

/** The input of `ReceivableLedger.issueForCashOut` (design D1); the real class is declared in A2. */
export interface FakeIssueInput {
  readonly cash_out_id: string;
  readonly employee_id: string;
  readonly kind: number;
  readonly principal_amount: bigint;
  readonly installment_amount: bigint | null;
  readonly repayment_start_date: string | null;
  readonly reason?: string;
  readonly issued_at: Date;
  readonly actor_user_id: string;
}

export type FakeLedgerCall =
  | { readonly method: 'issueForCashOut'; readonly input: FakeIssueInput }
  | {
      readonly method: 'updateReasonForCashOut';
      readonly cash_out_id: string;
      readonly reason: string;
      readonly actor_user_id: string;
    }
  | {
      readonly method: 'cancelForCashOut';
      readonly cash_out_id: string;
      readonly actor_user_id: string;
      readonly reason: string;
    };

/**
 * A recording stand-in for the receivable ledger (row 52 implements the real one): it keeps every call in
 * order, answers a receivable id of its own and fails on demand with the error a test hands it, so a test
 * asserts the input the cash out gave the ledger and the rollback when the ledger refuses.
 */
export class FakeReceivableLedger {
  readonly calls: FakeLedgerCall[] = [];
  private readonly ids = new Map<string, string>();
  private failure: Error | null = null;

  /** The next ledger call throws `error` once (e.g. a `ProblemException` `self_issue`). */
  failNextWith(error: Error): void {
    this.failure = error;
  }

  private take(): Error | null {
    const error = this.failure;
    this.failure = null;
    return error;
  }

  issueForCashOut(_tx: unknown, input: FakeIssueInput): Promise<{ receivable_id: string }> {
    const failed = this.take();
    if (failed !== null) return Promise.reject(failed);
    this.calls.push({ method: 'issueForCashOut', input });
    const receivable_id = randomUUID();
    this.ids.set(input.cash_out_id, receivable_id);
    return Promise.resolve({ receivable_id });
  }

  updateReasonForCashOut(
    _tx: unknown,
    cash_out_id: string,
    change: { readonly reason: string },
    actor_user_id: string,
  ): Promise<void> {
    const failed = this.take();
    if (failed !== null) return Promise.reject(failed);
    this.calls.push({
      method: 'updateReasonForCashOut',
      cash_out_id,
      reason: change.reason,
      actor_user_id,
    });
    return Promise.resolve();
  }

  cancelForCashOut(
    _tx: unknown,
    cash_out_id: string,
    actor_user_id: string,
    reason: string,
  ): Promise<void> {
    const failed = this.take();
    if (failed !== null) return Promise.reject(failed);
    this.calls.push({ method: 'cancelForCashOut', cash_out_id, actor_user_id, reason });
    return Promise.resolve();
  }

  idsForCashOuts(
    _db: unknown,
    cash_out_ids: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    const found = new Map<string, string>();
    for (const id of cash_out_ids) {
      const receivable = this.ids.get(id);
      if (receivable !== undefined) found.set(id, receivable);
    }
    return Promise.resolve(found);
  }
}

/**
 * The test role "Pay data viewer": `payroll.view` at company scope for one employee (U Kyaw Zin by default),
 * so a scenario can show the private advance taker to a caller whose only private code is `payroll.view`.
 * `receivable.issue` and `payroll.view` are in the catalogue already; the Admin role holds both by the sync.
 */
export function grantPayDataViewer(
  prisma: PrismaService,
  employeeId: string = FIXTURE_IDS.employees.E001,
): Promise<Assignment> {
  return assignRole(prisma, {
    name: 'Pay data viewer',
    employeeId,
    codes: ['payroll.view'],
    scope: ScopeType.COMPANY,
  });
}
