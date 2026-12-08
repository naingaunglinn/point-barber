import { Injectable } from '@nestjs/common';
import { type BusinessDate, ErrorCode, businessDateOf } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { CurrentCompany } from '../../people/index.js';
import { PayrollRunsRepository } from '../repositories/payroll-runs.repository.js';

// PayrollLock — finalized periods are frozen (P5-RULE-10 · API-IDEM-06 · CG-DB-08 · add-walkin-visit-
// checkout design D1). In the one lock order it comes second: day lock → payroll lock → row locks.

const isoDate = (date: Date): string => businessDateOf(date);

/** A frozen payroll run covering a date, as `PayrollLock.finalizedRunFor` answers (P5-RULE-10). */
export interface FinalizedRunRef {
  readonly run_id: string;
  readonly period: { readonly start: BusinessDate; readonly end: BusinessDate };
  readonly status: number;
}

@Injectable()
export class PayrollLock {
  constructor(
    private readonly repository: PayrollRunsRepository,
    private readonly company: CurrentCompany,
  ) {}

  /**
   * The shared payroll lock, held to commit (P5-RULE-10 · API-IDEM-06): Calculate takes it first, so that
   * the carry and the pending balances read a stable set of other runs. It never waits for another shared
   * holder; it waits for `lockExclusive`.
   */
  async lockShared(tx: Tx): Promise<void> {
    await this.repository.lockPayrollShared(tx, await this.company.id(tx));
  }

  /**
   * The exclusive payroll lock, held to commit: finalize and reopen of add-payroll-finalize-pay take it. It
   * waits for every shared holder and blocks new ones.
   */
  async lockExclusive(tx: Tx): Promise<void> {
    await this.repository.lockPayrollExclusive(tx, await this.company.id(tx));
  }

  /**
   * The shared payroll lock, then the last frozen period: a date on or before its end → 423
   * `payroll_finalized` with that run (P5-RULE-03 · P5-RULE-10, add-commission-plans design D1). It also
   * stops a date before the first frozen period, which `assertNotFinalized` (a date inside a run) lets by.
   * Implements `PayrollLockPort` of `commission`; no frozen run → passes. `employeeId` fills the 423
   * `context.employee_id` of a salary write (add-salaries-pay-tab spec "A salary may not start on or before…").
   */
  async assertOpenFrom(
    tx: Tx,
    date: BusinessDate,
    employeeId: string | null = null,
  ): Promise<void> {
    const companyId = await this.company.id(tx);
    await this.repository.lockPayrollShared(tx, companyId);
    const run = await this.repository.lastFrozenRun(tx, companyId);
    if (run === null || date > isoDate(run.period_end)) return;
    throw new ProblemException(ErrorCode.PAYROLL_FINALIZED, 423, {
      context: {
        employee_id: employeeId,
        run_id: run.id,
        period: { start: isoDate(run.period_start), end: isoDate(run.period_end) },
        status: run.status,
      },
    });
  }

  /**
   * The shared payroll lock, then the runs covering `dates`: a date inside a FINALIZED / PUBLISHED /
   * PAID run → 423 `payroll_finalized { employee_id, run_id, period: { start, end }, status }`, where
   * `employee_id` is the first of `employee_ids`, null when none was passed.
   */
  async assertNotFinalized(
    tx: Tx,
    input: { readonly employee_ids?: readonly string[]; readonly dates: readonly BusinessDate[] },
  ): Promise<void> {
    const companyId = await this.company.id(tx);
    await this.repository.lockPayrollShared(tx, companyId);
    const run = await this.repository.frozenRunCovering(tx, companyId, input.dates);
    if (run === null) return;
    throw new ProblemException(ErrorCode.PAYROLL_FINALIZED, 423, {
      context: {
        employee_id: input.employee_ids?.[0] ?? null,
        run_id: run.id,
        period: { start: isoDate(run.period_start), end: isoDate(run.period_end) },
        status: run.status,
      },
    });
  }

  /**
   * The FINALIZED / PUBLISHED / PAID run whose period holds `date`, or null — a read-only lookup that
   * takes no lock (P5-RULE-10 "Read-only lookups"; add-attendance-clock design D13). The automatic close
   * of a stale open record asks it: inside a frozen period it writes no exception.
   */
  async finalizedRunFor(db: Tx, date: BusinessDate): Promise<FinalizedRunRef | null> {
    const run = await this.repository.frozenRunCovering(db, await this.company.id(db), [date]);
    if (run === null) return null;
    return {
      run_id: run.id,
      period: { start: isoDate(run.period_start), end: isoDate(run.period_end) },
      status: run.status,
    };
  }

  /**
   * The end date of the last FINALIZED / PUBLISHED / PAID period, or null when no run was ever frozen — a
   * read-only lookup that takes no lock (P5-RULE-10 "Read-only lookups"). Leave created on behalf of an
   * attendance exception starts at the day after it (add-attendance-records design D9 · P2.LV.03).
   */
  async lastFinalizedEnd(db: Tx): Promise<BusinessDate | null> {
    const run = await this.repository.lastFrozenRun(db, await this.company.id(db));
    return run === null ? null : isoDate(run.period_end);
  }

  /** The frozen periods overlapping `from` … `to` — one read for a list that marks each row `locked`. */
  async frozenPeriodsIn(
    db: Tx,
    range: { readonly from: BusinessDate; readonly to: BusinessDate },
  ): Promise<{ start: BusinessDate; end: BusinessDate }[]> {
    const runs = await this.repository.frozenRunsOverlapping(db, await this.company.id(db), range);
    return runs.map((run) => ({ start: isoDate(run.period_start), end: isoDate(run.period_end) }));
  }
}
