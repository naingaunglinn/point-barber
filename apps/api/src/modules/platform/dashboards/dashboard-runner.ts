import { Injectable } from '@nestjs/common';
import {
  type BusinessDate,
  ErrorCode,
  REPORT_STATEMENT_TIMEOUT_MS,
  toMmtIso,
  todayMmt,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { ReportBranchesRepository } from '../repositories/report-branches.repository.js';
import type { DashboardContext } from './dashboard-registry.js';

// One dashboard request (add-dashboards design D1 · reading 4 · P8-RULE-14): the date resolved (default today in MMT;
// a later date answers 422 `date_in_future` before anything is read), the caller read from the request context, then
// ONE `REPEATABLE READ READ ONLY` snapshot in which every supplier function runs, so the tiles of one answer agree
// (ADR-015). Nothing is written — no audit row, no event (reading 9 · API-AUD-01).
export interface DashboardRun {
  readonly ctx: DashboardContext;
  /** Every active branch, in branch-code order. */
  readonly allBranchIds: readonly string[];
  /** `generated_at` — the instant the request was served, in MMT. */
  readonly generatedAt: string;
}

@Injectable()
export class DashboardRunner {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly clock: Clock,
    private readonly branches: ReportBranchesRepository,
  ) {}

  async run<T>(
    requestedDate: BusinessDate | undefined,
    work: (run: DashboardRun) => Promise<T>,
  ): Promise<T> {
    const now = this.clock.now();
    const today = todayMmt(now);
    const date = requestedDate ?? today;
    if (date > today) throw new ProblemException(ErrorCode.DATE_IN_FUTURE, 422);
    const caller = RequestContext.current();
    if (caller?.grants === undefined || caller.user_id === undefined) {
      throw new ProblemException(ErrorCode.UNAUTHENTICATED, 401);
    }
    const { grants, user_id: userId, employee_id: employeeId } = caller;
    const allBranchIds = await this.branches.ids();
    return this.transactions.snapshot(
      (tx) =>
        work({
          ctx: { tx, grants, userId, employeeId, allBranchIds, today, date },
          allBranchIds,
          generatedAt: toMmtIso(now),
        }),
      { timeoutMs: REPORT_STATEMENT_TIMEOUT_MS },
    );
  }
}
