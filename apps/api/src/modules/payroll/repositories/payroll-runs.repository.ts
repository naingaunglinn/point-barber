import { Injectable } from '@nestjs/common';
import { PayrollRunStatus } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The payroll runs (Part 5 — the payroll module owns payroll_runs). This change only reads them;
// finalize and reopen come with the payroll changes.

export interface FinalizedRun {
  readonly id: string;
  readonly period_start: Date;
  readonly period_end: Date;
  readonly status: number;
}

/** The statuses that freeze a period: FINALIZED, PUBLISHED, PAID (P5-RULE-10). */
const FROZEN = [PayrollRunStatus.FINALIZED, PayrollRunStatus.PUBLISHED, PayrollRunStatus.PAID];

@Injectable()
export class PayrollRunsRepository {
  /**
   * The shared payroll lock (P5-RULE-10): `pg_advisory_xact_lock_shared(hashtextextended('payroll:'
   * || company_id, 0))`, one key per company, held to commit. Finalize and reopen take it exclusive.
   */
  async lockPayrollShared(tx: Tx, companyId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${`payroll:${companyId}`}, 0))`;
  }

  /** The frozen run with the latest period end: the frozen period of the company (P5-RULE-10). */
  async lastFrozenRun(db: Tx, companyId: string): Promise<FinalizedRun | null> {
    return db.payroll_runs.findFirst({
      where: { company_id: companyId, status: { in: FROZEN } },
      orderBy: { period_end: 'desc' },
      select: { id: true, period_start: true, period_end: true, status: true },
    });
  }

  /** The first frozen run whose period contains one of `dates` (Myanmar calendar dates). */
  async frozenRunCovering(
    db: Tx,
    companyId: string,
    dates: readonly string[],
  ): Promise<FinalizedRun | null> {
    const days = dates.map((date) => new Date(`${date}T00:00:00Z`));
    return db.payroll_runs.findFirst({
      where: {
        company_id: companyId,
        status: { in: FROZEN },
        OR: days.map((day) => ({ period_start: { lte: day }, period_end: { gte: day } })),
      },
      orderBy: { period_start: 'asc' },
      select: { id: true, period_start: true, period_end: true, status: true },
    });
  }

  /** The frozen runs whose period overlaps `from` … `to` (Myanmar calendar dates, both inclusive). */
  async frozenRunsOverlapping(
    db: Tx,
    companyId: string,
    range: { readonly from: string; readonly to: string },
  ): Promise<FinalizedRun[]> {
    return db.payroll_runs.findMany({
      where: {
        company_id: companyId,
        status: { in: FROZEN },
        period_start: { lte: new Date(`${range.to}T00:00:00Z`) },
        period_end: { gte: new Date(`${range.from}T00:00:00Z`) },
      },
      orderBy: { period_start: 'asc' },
      take: FROZEN_RUNS_CEILING,
      select: { id: true, period_start: true, period_end: true, status: true },
    });
  }

  /**
   * The ids among `assignmentIds` that a commission result of a FINALIZED, PUBLISHED or PAID run references
   * (P5-RULE-03: a DRAFT or CALCULATED run does not freeze an assignment). `payroll` reads
   * `commission_results` here; `commission` writes no result.
   */
  async usedAssignmentIds(db: Tx, assignmentIds: readonly string[]): Promise<Set<string>> {
    if (assignmentIds.length === 0) return new Set();
    const rows = await db.commission_results.findMany({
      where: {
        employee_commission_plan_id: { in: [...assignmentIds] },
        payroll_runs: { status: { in: FROZEN } },
      },
      select: { employee_commission_plan_id: true },
      distinct: ['employee_commission_plan_id'],
      take: assignmentIds.length,
    });
    return new Set(rows.map((row) => row.employee_commission_plan_id));
  }
}

/** A month of dates overlaps at most a handful of runs (one period per month); the ceiling is generous. */
const FROZEN_RUNS_CEILING = 50;
