import { Injectable } from '@nestjs/common';
import { CommissionResultLineKind, PayrollRunStatus } from '@point/shared';
import { z } from 'zod';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { OriginalEarnLine } from '../calc/reversal.js';

// The payroll runs (Part 5 — the payroll module owns payroll_runs). This change only reads them;
// finalize and reopen come with the payroll changes.

export interface FinalizedRun {
  readonly id: string;
  readonly period_start: Date;
  readonly period_end: Date;
  readonly status: number;
}

const earnLineSchema = z.object({
  id: z.uuid(),
  sale_item_id: z.uuid(),
  employee_id: z.uuid(),
  employee_commission_plan_id: z.uuid(),
  branch_id: z.uuid(),
  rate_percent: z.string(),
  run_calculated_at: z.date(),
});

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
   * The EARN lines of `saleItemIds` that sit in a FINALIZED, PUBLISHED or PAID run — the originals of the
   * REVERSAL lines (P5-RULE-02, task 3.8). One statement; ids go as one array parameter, so any number of
   * ids (up to the input ceiling) stays under the bind limit.
   */
  async frozenEarnLines(db: Tx, saleItemIds: readonly string[]): Promise<OriginalEarnLine[]> {
    if (saleItemIds.length === 0) return [];
    const rows = await db.$queryRaw<unknown[]>`
      SELECT l.id, l.sale_item_id, r.employee_id, r.employee_commission_plan_id, l.branch_id,
        l.rate_percent::text AS rate_percent, p.calculated_at AS run_calculated_at
      FROM commission_result_lines l
      JOIN commission_results r ON r.id = l.commission_result_id
      JOIN payroll_runs p ON p.id = r.payroll_run_id
      WHERE l.kind = ${CommissionResultLineKind.EARN}::smallint
        AND l.sale_item_id = ANY(${[...saleItemIds]}::uuid[])
        AND p.status = ANY(${[...FROZEN]}::smallint[])
        AND p.calculated_at IS NOT NULL`;
    return rows.map((row) => earnLineSchema.parse(row));
  }

  /**
   * The ids among `refundItemIds` that a REVERSAL line of any run other than `exceptRunId` already holds
   * (`commission_result_lines_one_reversal`): the run being recalculated does not count its own old lines.
   */
  async reversedRefundItemIds(
    db: Tx,
    refundItemIds: readonly string[],
    exceptRunId: string,
  ): Promise<Set<string>> {
    if (refundItemIds.length === 0) return new Set();
    const rows = await db.$queryRaw<{ refund_item_id: string }[]>`
      SELECT l.refund_item_id
      FROM commission_result_lines l
      JOIN commission_results r ON r.id = l.commission_result_id
      WHERE l.kind = ${CommissionResultLineKind.REVERSAL}::smallint
        AND l.refund_item_id = ANY(${[...refundItemIds]}::uuid[])
        AND r.payroll_run_id <> ${exceptRunId}::uuid`;
    return new Set(rows.map((row) => row.refund_item_id));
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
