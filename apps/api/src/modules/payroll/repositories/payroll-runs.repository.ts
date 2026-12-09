import { Injectable } from '@nestjs/common';
import { CommissionResultLineKind, PayrollRunStatus, PayrollSystemCode } from '@point/shared';
import { z } from 'zod';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { OriginalEarnLine } from '../calc/reversal.js';

// The payroll runs (Part 5 — the payroll module owns payroll_runs and the five tables below it). Create, the
// reads and cancel are here (add-payroll-runs A2b); Calculate and the review writes come with later parts;
// finalize and reopen come with add-payroll-finalize-pay.

export interface FinalizedRun {
  readonly id: string;
  readonly period_start: Date;
  readonly period_end: Date;
  readonly status: number;
}

/** A stored run (`payroll_runs`, every column). */
export type RunModel = NonNullable<Awaited<ReturnType<Tx['payroll_runs']['findFirst']>>>;

/** The sums of one run's entries; the commission part is the sum of its COMMISSION-category lines. */
export interface RunTotals {
  readonly employees: number;
  readonly basic_amount: bigint;
  readonly commission_amount: bigint;
  readonly gross_amount: bigint;
  readonly deduction_amount: bigint;
  readonly net_amount: bigint;
}

export interface RunPageQuery {
  readonly statuses?: readonly number[];
  readonly from?: string;
  readonly to?: string;
  readonly after?: string;
  readonly take: number;
}

/** The full before-image of a run's derived rows, as the audit row of a cancel holds it (owner RN6 = A). */
export interface DerivedRows {
  readonly entries: unknown;
  readonly lines: unknown;
  readonly attendance_items: unknown;
  readonly commission_results: unknown;
  readonly commission_result_lines: unknown;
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

  /**
   * The exclusive payroll lock (P5-RULE-10): the same key as the shared one, taken by finalize and reopen of
   * add-payroll-finalize-pay; it waits for every shared holder and blocks new ones until commit.
   */
  async lockPayrollExclusive(tx: Tx, companyId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`payroll:${companyId}`}, 0))`;
  }

  /**
   * The run-create lock: `pg_advisory_xact_lock(hashtextextended('payrollrun:' || company_id, 0))`, held to commit
   * (CG-DB-08). Two creates of overlapping periods that both reach the EXCLUDE `payroll_runs_no_overlap` can
   * deadlock (40P01) while each checks the other's tuple; taken first, it makes the second create wait for the
   * first to commit and then read its run as an overlap (409). The exclusion stays the last line (API-IDEM-05).
   */
  async lockRunCreate(tx: Tx, companyId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`payrollrun:${companyId}`}, 0))`;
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

  /** The run `FOR UPDATE` (the first row lock of cancel, P5-RULE-05); false when it is not the company's. */
  async lockRun(tx: Tx, companyId: string, runId: string): Promise<boolean> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM payroll_runs
      WHERE id = ${runId}::uuid AND company_id = ${companyId}::uuid FOR UPDATE`;
    return rows.length > 0;
  }

  async findRun(db: Tx, companyId: string, runId: string): Promise<RunModel | null> {
    return db.payroll_runs.findFirst({ where: { id: runId, company_id: companyId } });
  }

  /** The non-cancelled run whose days overlap `start` … `end` (the oldest first), or null. */
  async overlappingRun(
    db: Tx,
    companyId: string,
    range: { readonly start: string; readonly end: string },
  ): Promise<{ id: string } | null> {
    return db.payroll_runs.findFirst({
      where: {
        company_id: companyId,
        status: { not: PayrollRunStatus.CANCELLED },
        period_start: { lte: new Date(`${range.end}T00:00:00Z`) },
        period_end: { gte: new Date(`${range.start}T00:00:00Z`) },
      },
      orderBy: { period_start: 'asc' },
      select: { id: true },
    });
  }

  /** The greatest `period_end` among the non-cancelled runs (the gap warning reads it), or null. */
  async latestPeriodEnd(db: Tx, companyId: string): Promise<Date | null> {
    const run = await db.payroll_runs.findFirst({
      where: { company_id: companyId, status: { not: PayrollRunStatus.CANCELLED } },
      orderBy: { period_end: 'desc' },
      select: { period_end: true },
    });
    return run?.period_end ?? null;
  }

  /**
   * A DRAFT run. Raw SQL, so that a refusal of the EXCLUDE `payroll_runs_no_overlap` (23P01) reaches the
   * service in a shape it can read (API-IDEM-05).
   */
  async insertRun(
    tx: Tx,
    run: {
      readonly id: string;
      readonly company_id: string;
      readonly period_type: number;
      readonly period_start: string;
      readonly period_end: string;
      readonly created_by_user_id: string;
      readonly now: Date;
    },
  ): Promise<void> {
    await tx.$executeRaw`
      INSERT INTO payroll_runs (id, company_id, period_type, period_start, period_end, status,
                                created_by_user_id, created_at, updated_at)
      VALUES (${run.id}::uuid, ${run.company_id}::uuid, ${run.period_type}::smallint,
              ${run.period_start}::date, ${run.period_end}::date, ${PayrollRunStatus.DRAFT}::smallint,
              ${run.created_by_user_id}::uuid, ${run.now}::timestamptz, ${run.now}::timestamptz)`;
  }

  /** Status 0 and `cancelled_at` (payroll_runs_status_fields_chk wants both). */
  async markCancelled(tx: Tx, runId: string, now: Date): Promise<void> {
    await tx.$executeRaw`
      UPDATE payroll_runs
      SET status = ${PayrollRunStatus.CANCELLED}::smallint, cancelled_at = ${now}::timestamptz,
          updated_at = ${now}::timestamptz
      WHERE id = ${runId}::uuid`;
  }

  /** One page, `period_start` descending then `id`; `after` is the id of the last row of the page before. */
  async runPage(db: Tx, companyId: string, query: RunPageQuery): Promise<RunModel[]> {
    return db.payroll_runs.findMany({
      where: {
        company_id: companyId,
        ...(query.statuses === undefined || query.statuses.length === 0
          ? {}
          : { status: { in: [...query.statuses] } }),
        ...(query.from === undefined
          ? {}
          : { period_end: { gte: new Date(`${query.from}T00:00:00Z`) } }),
        ...(query.to === undefined
          ? {}
          : { period_start: { lte: new Date(`${query.to}T00:00:00Z`) } }),
      },
      orderBy: [{ period_start: 'desc' }, { id: 'asc' }],
      ...(query.after === undefined ? {} : { cursor: { id: query.after }, skip: 1 }),
      take: query.take,
    });
  }

  /** The runs of the company in one of `statuses` — what a list read with that `status` filter would total. */
  countRuns(db: Tx, companyId: string, statuses: readonly number[]): Promise<number> {
    return db.payroll_runs.count({
      where: { company_id: companyId, status: { in: [...statuses] } },
    });
  }

  /** The totals of each run: two set-based statements however many runs (CG-DB-09). A run without entries is absent. */
  async totalsOf(db: Tx, runIds: readonly string[]): Promise<Map<string, RunTotals>> {
    if (runIds.length === 0) return new Map();
    const ids = [...runIds];
    const sums = await db.$queryRaw<
      {
        run_id: string;
        employees: number;
        basic_amount: bigint;
        gross_amount: bigint;
        deduction_amount: bigint;
        net_amount: bigint;
      }[]
    >`
      SELECT payroll_run_id AS run_id, count(*)::int AS employees,
             sum(basic_salary_amount)::bigint AS basic_amount, sum(gross_amount)::bigint AS gross_amount,
             sum(deduction_amount)::bigint AS deduction_amount, sum(net_amount)::bigint AS net_amount
      FROM payroll_entries WHERE payroll_run_id = ANY(${ids}::uuid[])
      GROUP BY payroll_run_id`;
    const commission = await db.$queryRaw<{ run_id: string; amount: bigint }[]>`
      SELECT e.payroll_run_id AS run_id, sum(l.amount)::bigint AS amount
      FROM payroll_lines l
      JOIN payroll_entries e ON e.id = l.payroll_entry_id
      JOIN payroll_line_categories c ON c.id = l.category_id
      WHERE e.payroll_run_id = ANY(${ids}::uuid[]) AND c.system_code = ${PayrollSystemCode.COMMISSION}::smallint
      GROUP BY e.payroll_run_id`;
    const commissionOf = new Map(commission.map((row) => [row.run_id, row.amount]));
    return new Map(
      sums.map((row) => [
        row.run_id,
        {
          employees: row.employees,
          basic_amount: row.basic_amount,
          commission_amount: commissionOf.get(row.run_id) ?? 0n,
          gross_amount: row.gross_amount,
          deduction_amount: row.deduction_amount,
          net_amount: row.net_amount,
        },
      ]),
    );
  }

  /** Every derived row of the run as JSON, one statement per table — the before-image of a cancel (RN6 = A). */
  async derivedRows(tx: Tx, runId: string): Promise<DerivedRows> {
    const one = async (rows: PromiseLike<{ rows: unknown }[]>): Promise<unknown> =>
      (await rows)[0]?.rows ?? [];
    return {
      entries: await one(tx.$queryRaw<{ rows: unknown }[]>`
        SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.id), '[]'::jsonb) AS rows
        FROM payroll_entries e WHERE e.payroll_run_id = ${runId}::uuid`),
      lines: await one(tx.$queryRaw<{ rows: unknown }[]>`
        SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.id), '[]'::jsonb) AS rows
        FROM payroll_lines l JOIN payroll_entries e ON e.id = l.payroll_entry_id
        WHERE e.payroll_run_id = ${runId}::uuid`),
      attendance_items: await one(tx.$queryRaw<{ rows: unknown }[]>`
        SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.id), '[]'::jsonb) AS rows
        FROM payroll_attendance_items i JOIN payroll_entries e ON e.id = i.payroll_entry_id
        WHERE e.payroll_run_id = ${runId}::uuid`),
      commission_results: await one(tx.$queryRaw<{ rows: unknown }[]>`
        SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]'::jsonb) AS rows
        FROM commission_results r WHERE r.payroll_run_id = ${runId}::uuid`),
      commission_result_lines: await one(tx.$queryRaw<{ rows: unknown }[]>`
        SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.id), '[]'::jsonb) AS rows
        FROM commission_result_lines l JOIN commission_results r ON r.id = l.commission_result_id
        WHERE r.payroll_run_id = ${runId}::uuid`),
    };
  }

  /**
   * The ordered deletes of a run's derived rows (owner RN6 = A, design D4): lines, items, result lines,
   * results, entries. The caller holds the run row lock and has written the before-image.
   */
  async deleteDerivedRows(tx: Tx, runId: string): Promise<void> {
    // hard-delete: owner RN6 = A (add-payroll-runs D4) — working rows of a run that is not FINALIZED
    await tx.$executeRaw`DELETE FROM payroll_lines WHERE payroll_entry_id IN (
      SELECT id FROM payroll_entries WHERE payroll_run_id = ${runId}::uuid)`;
    // hard-delete: owner RN6 = A (add-payroll-runs D4) — working rows of a run that is not FINALIZED
    await tx.$executeRaw`DELETE FROM payroll_attendance_items WHERE payroll_entry_id IN (
      SELECT id FROM payroll_entries WHERE payroll_run_id = ${runId}::uuid)`;
    // hard-delete: owner RN6 = A (add-payroll-runs D4) — working rows of a run that is not FINALIZED
    await tx.$executeRaw`DELETE FROM commission_result_lines WHERE commission_result_id IN (
      SELECT id FROM commission_results WHERE payroll_run_id = ${runId}::uuid)`;
    // hard-delete: owner RN6 = A (add-payroll-runs D4) — working rows of a run that is not FINALIZED
    await tx.$executeRaw`DELETE FROM commission_results WHERE payroll_run_id = ${runId}::uuid`;
    // hard-delete: owner RN6 = A (add-payroll-runs D4) — working rows of a run that is not FINALIZED
    await tx.$executeRaw`DELETE FROM payroll_entries WHERE payroll_run_id = ${runId}::uuid`;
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
