import { Injectable } from '@nestjs/common';
import { CommissionResultLineKind, PayrollRunStatus } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';

// The statements of report ⑦ Commission & payroll (add-reports-operations part E · design D3 · P8.RPT.08 ·
// P8-RULE-15 ⑦ · D-COM-01 – 04 · D-PAYR-06 / 08 · owner OP-M2 = A, OP-M3 = A · CG-DB-09): read-only, run inside the
// report's one REPEATABLE READ snapshot, a fixed number of statements whatever the data. `payroll` reads its own
// tables here; the employee name is the only other table (read-only report join, ADR-015).

const FINAL = [PayrollRunStatus.FINALIZED, PayrollRunStatus.PUBLISHED, PayrollRunStatus.PAID];

/** A named employee of a cell: `{ id, name_mm, name_en }`. */
export interface EmployeeCell {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
}

/** The entry of one employee in one final run (D3 item 1); `month` is the month of the run's `period_end`. */
export interface FinalEntryRow {
  readonly month: string;
  readonly run_id: string;
  readonly run_status: number;
  readonly paid_at: Date | null;
  readonly entry_id: string;
  readonly employee: EmployeeCell;
  readonly basic: bigint;
  readonly gross: bigint;
  readonly deduction: bigint;
  readonly net: bigint;
}

/** The commission figures of one employee in one run. */
export interface CommissionRow {
  readonly run_id: string;
  readonly employee_id: string;
  /** Σ `commission_results.commissionable_amount`. */
  readonly commissionable: bigint;
  /** Σ EARN line `base_amount` — what the branch filter reads instead of the result's own total. */
  readonly earn_base: bigint;
  readonly commission: bigint;
  /** Σ REVERSAL line commission, at most 0. */
  readonly reversal: bigint;
  /** The `tier_breakdown` of each result, as stored. */
  readonly breakdowns: readonly unknown[];
}

export interface AllocationRow {
  readonly entry_id: string;
  readonly gross: bigint;
}

export interface FinalFilter {
  /** Business dates `YYYY-MM-DD`, whole months. */
  readonly from: string;
  readonly to: string;
  readonly employeeIds: readonly string[] | undefined;
}

const employeeIn = (column: string, ids: readonly string[] | undefined): Prisma.Sql =>
  ids === undefined || ids.length === 0
    ? Prisma.sql`TRUE`
    : Prisma.sql`${Prisma.raw(column)} = ANY(${[...ids]}::uuid[])`;

@Injectable()
export class CommissionPayrollReportRepository {
  /** Every entry of a run in status 3 – 5 whose `period_end` lies in the period (a CANCELLED run never; OP-M1 part b). */
  finalEntries(db: Tx, f: FinalFilter): Promise<FinalEntryRow[]> {
    return db.$queryRaw<FinalEntryRow[]>`
      SELECT to_char(r.period_end, 'YYYY-MM') AS month, r.id AS run_id, r.status AS run_status, r.paid_at,
        pe.id AS entry_id,
        jsonb_build_object('id', e.id, 'name_mm', e.name_mm, 'name_en', e.name_en) AS employee,
        pe.basic_salary_amount AS basic, pe.gross_amount AS gross, pe.deduction_amount AS deduction,
        pe.net_amount AS net
      FROM payroll_runs r
      JOIN payroll_entries pe ON pe.payroll_run_id = r.id
      JOIN employees e ON e.id = pe.employee_id
      WHERE r.status = ANY(${[...FINAL]}::smallint[])
        AND r.period_end BETWEEN ${f.from}::date AND ${f.to}::date
        AND ${employeeIn('pe.employee_id', f.employeeIds)}
      ORDER BY r.period_end DESC, e.name_mm COLLATE "my-x-icu", e.id`;
  }

  /**
   * The commission figures per (run, employee), two statements: the results (total and tier breakdown) and the
   * lines (EARN and REVERSAL sums, only of `branchIds` when given — owner OP-M3 = A).
   */
  async commission(
    db: Tx,
    runIds: readonly string[],
    employeeIds: readonly string[] | undefined,
    branchIds: readonly string[] | undefined,
  ): Promise<CommissionRow[]> {
    if (runIds.length === 0) return [];
    const runs = [...runIds];
    const results = await db.$queryRaw<
      { run_id: string; employee_id: string; commissionable: bigint; breakdowns: unknown[] }[]
    >`
      SELECT cr.payroll_run_id AS run_id, cr.employee_id,
        COALESCE(SUM(cr.commissionable_amount), 0)::bigint AS commissionable,
        COALESCE(jsonb_agg(cr.tier_breakdown) FILTER (WHERE cr.tier_breakdown IS NOT NULL), '[]'::jsonb) AS breakdowns
      FROM commission_results cr
      WHERE cr.payroll_run_id = ANY(${runs}::uuid[]) AND ${employeeIn('cr.employee_id', employeeIds)}
      GROUP BY 1, 2`;
    const branch =
      branchIds === undefined || branchIds.length === 0
        ? Prisma.sql`TRUE`
        : Prisma.sql`l.branch_id = ANY(${[...branchIds]}::uuid[])`;
    const lines = await db.$queryRaw<
      {
        run_id: string;
        employee_id: string;
        earn_base: bigint;
        commission: bigint;
        reversal: bigint;
      }[]
    >`
      SELECT cr.payroll_run_id AS run_id, cr.employee_id,
        COALESCE(SUM(l.base_amount) FILTER (WHERE l.kind = ${CommissionResultLineKind.EARN}), 0)::bigint AS earn_base,
        COALESCE(SUM(l.commission_amount) FILTER (WHERE l.kind = ${CommissionResultLineKind.EARN}), 0)::bigint AS commission,
        COALESCE(SUM(l.commission_amount) FILTER (WHERE l.kind = ${CommissionResultLineKind.REVERSAL}), 0)::bigint AS reversal
      FROM commission_result_lines l
      JOIN commission_results cr ON cr.id = l.commission_result_id
      WHERE cr.payroll_run_id = ANY(${runs}::uuid[]) AND ${employeeIn('cr.employee_id', employeeIds)} AND ${branch}
      GROUP BY 1, 2`;
    const key = (row: { run_id: string; employee_id: string }): string =>
      `${row.run_id}|${row.employee_id}`;
    const byLines = new Map(lines.map((row) => [key(row), row]));
    return results.map((row) => {
      const line = byLines.get(key(row));
      return {
        run_id: row.run_id,
        employee_id: row.employee_id,
        commissionable: row.commissionable,
        earn_base: line?.earn_base ?? 0n,
        commission: line?.commission ?? 0n,
        reversal: line?.reversal ?? 0n,
        breakdowns: row.breakdowns,
      };
    });
  }

  /** The gross allocated to `branchIds` per entry (owner OP-M3 = A). */
  allocations(
    db: Tx,
    entryIds: readonly string[],
    branchIds: readonly string[],
  ): Promise<AllocationRow[]> {
    if (entryIds.length === 0) return Promise.resolve([]);
    return db.$queryRaw<AllocationRow[]>`
      SELECT a.payroll_entry_id AS entry_id, SUM(a.allocated_gross_amount)::bigint AS gross
      FROM payroll_entry_branch_allocations a
      WHERE a.payroll_entry_id = ANY(${[...entryIds]}::uuid[]) AND a.branch_id = ANY(${[...branchIds]}::uuid[])
      GROUP BY 1`;
  }

  /** The months (`YYYY-MM` of `period_end`) that hold a run in status 3 – 5, even one without entries. */
  async finalMonths(db: Tx, f: Pick<FinalFilter, 'from' | 'to'>): Promise<Set<string>> {
    const rows = await db.$queryRaw<{ month: string }[]>`
      SELECT DISTINCT to_char(r.period_end, 'YYYY-MM') AS month
      FROM payroll_runs r
      WHERE r.status = ANY(${[...FINAL]}::smallint[]) AND r.period_end BETWEEN ${f.from}::date AND ${f.to}::date`;
    return new Set(rows.map((row) => row.month));
  }

  /** The name cells of `ids` (provisional rows; one statement). */
  async employeeCells(db: Tx, ids: readonly string[]): Promise<Map<string, EmployeeCell>> {
    if (ids.length === 0) return new Map();
    const rows = await db.$queryRaw<EmployeeCell[]>`
      SELECT e.id, e.name_mm, e.name_en FROM employees e WHERE e.id = ANY(${[...ids]}::uuid[])`;
    return new Map(rows.map((row) => [row.id, row]));
  }

  /**
   * The refund items among `refundItemIds` that a REVERSAL line of a run in status 3 – 5 already holds: a provisional
   * month treats a refund held only by a DRAFT or CALCULATED run as still to be reversed (it shows what the next
   * Calculate would book, add-reports-operations design D3 item 2).
   */
  async reversedByFinalRuns(db: Tx, refundItemIds: readonly string[]): Promise<Set<string>> {
    if (refundItemIds.length === 0) return new Set();
    const rows = await db.$queryRaw<{ refund_item_id: string }[]>`
      SELECT l.refund_item_id
      FROM commission_result_lines l
      JOIN commission_results cr ON cr.id = l.commission_result_id
      JOIN payroll_runs r ON r.id = cr.payroll_run_id
      WHERE l.kind = ${CommissionResultLineKind.REVERSAL}::smallint
        AND l.refund_item_id = ANY(${[...refundItemIds]}::uuid[])
        AND r.status = ANY(${[...FINAL]}::smallint[])`;
    return new Set(rows.map((row) => row.refund_item_id));
  }
}
