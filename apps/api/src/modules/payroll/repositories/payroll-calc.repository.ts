import { Injectable } from '@nestjs/common';
import { PayrollRunStatus, PayrollSystemCode } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { assertWithinCeiling, READ_ROW_CEILING } from '../../../common/limits.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type {
  Category,
  SavedManualLine,
  SavedOverride,
  SavedWork,
} from '../calc/payroll-engine.js';

// The reads and the row writes of Calculate (add-payroll-runs design D3 · D4 · D6): `payroll` owns the six tables
// below. Every read is one statement for all employees (CG-DB-09); every write is a batch (`createMany`, at most
// `BATCH` rows a statement). The caller holds the payroll lock and the run row lock.

const FROZEN = [PayrollRunStatus.FINALIZED, PayrollRunStatus.PUBLISHED, PayrollRunStatus.PAID];
const DAY = (value: string): Date => new Date(`${value}T00:00:00Z`);
const BATCH = 1_000;

export type EntryInsert = Prisma.payroll_entriesCreateManyInput;
export type LineInsert = Prisma.payroll_linesCreateManyInput;
export type ResultInsert = Prisma.commission_resultsCreateManyInput;
export type ResultLineInsert = Prisma.commission_result_linesCreateManyInput;

const chunks = <T>(rows: readonly T[]): T[][] =>
  Array.from({ length: Math.ceil(rows.length / BATCH) }, (_, i) =>
    rows.slice(i * BATCH, (i + 1) * BATCH),
  );

@Injectable()
export class PayrollCalcRepository {
  /** Employees with a non-archived salary row overlapping the period (the entry source of task 3.3). */
  async salaryEmployeeIds(db: Tx, range: { start: string; end: string }): Promise<string[]> {
    const rows = await db.$queryRaw<{ employee_id: string }[]>`
      SELECT DISTINCT employee_id FROM employee_salaries
      WHERE archived_at IS NULL AND effective_from <= ${DAY(range.end)}::date
        AND (effective_to IS NULL OR effective_to >= ${DAY(range.start)}::date)
      LIMIT ${READ_ROW_CEILING + 1}::int`;
    return assertWithinCeiling(rows, 'payroll salary employees').map((row) => row.employee_id);
  }

  /** The system categories BASIC, COMMISSION and COMMISSION_REVERSAL of the company, by `system_code`. */
  async systemCategories(db: Tx, companyId: string): Promise<Map<number, Category>> {
    const rows = await db.payroll_line_categories.findMany({
      where: {
        company_id: companyId,
        archived_at: null,
        system_code: {
          in: [
            PayrollSystemCode.BASIC,
            PayrollSystemCode.COMMISSION,
            PayrollSystemCode.COMMISSION_REVERSAL,
          ],
        },
      },
      select: { id: true, system_code: true, sort_order: true, name_mm: true, name_en: true },
      take: 8,
    });
    return new Map(rows.map((row) => [row.system_code ?? 0, row]));
  }

  /** The oldest non-cancelled run before `start` that is still DRAFT or CALCULATED (the guard of D3). */
  async earlierOpenRun(db: Tx, companyId: string, start: Date): Promise<{ id: string } | null> {
    return db.payroll_runs.findFirst({
      where: {
        company_id: companyId,
        status: { in: [PayrollRunStatus.DRAFT, PayrollRunStatus.CALCULATED] },
        period_start: { lt: start },
      },
      orderBy: [{ period_start: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
  }

  /** The MANUAL lines and the overrides of AUTO lines of the run, before its derived rows are deleted (D3 step 5). */
  async savedWork(db: Tx, runId: string): Promise<SavedWork> {
    const manual = await db.$queryRaw<SavedManualLine[]>`
      SELECT l.id, e.employee_id, l.category_id, l.kind::int AS kind, l.description_mm, l.description_en,
             l.amount, l.sort_order::int AS sort_order, l.created_at
      FROM payroll_lines l JOIN payroll_entries e ON e.id = l.payroll_entry_id
      WHERE e.payroll_run_id = ${runId}::uuid AND l.source = 2
      ORDER BY l.created_at, l.id LIMIT ${READ_ROW_CEILING + 1}::int`;
    const overrides = await db.$queryRaw<SavedOverride[]>`
      SELECT e.employee_id, l.category_id,
             COALESCE(r.employee_commission_plan_id::text, l.employee_receivable_id::text, '') AS ref,
             l.amount, l.auto_amount, l.override_reason, l.override_by_user_id
      FROM payroll_lines l JOIN payroll_entries e ON e.id = l.payroll_entry_id
      LEFT JOIN commission_results r ON r.id = l.commission_result_id
        AND l.category_id IN (SELECT id FROM payroll_line_categories WHERE system_code = ${PayrollSystemCode.COMMISSION}::smallint)
      WHERE e.payroll_run_id = ${runId}::uuid AND l.source = 1 AND l.override_reason IS NOT NULL
      LIMIT ${READ_ROW_CEILING + 1}::int`;
    return {
      manual: assertWithinCeiling(manual, 'payroll saved manual lines'),
      overrides: assertWithinCeiling(overrides, 'payroll saved overrides'),
    };
  }

  /**
   * `reversal_outstanding` per employee (P5-RULE-02 Carry): Σ |REVERSAL commission| in the runs of status 3, 4, 5
   * minus Σ amount of the AUTO COMMISSION_REVERSAL lines of those runs, above 0 only. MANUAL lines never count.
   */
  async reversalOutstanding(db: Tx, companyId: string): Promise<Map<string, bigint>> {
    const rows = await db.$queryRaw<{ employee_id: string; outstanding: bigint }[]>`
      WITH owed AS (
        SELECT r.employee_id, sum(-l.commission_amount) AS amount
        FROM commission_result_lines l
        JOIN commission_results r ON r.id = l.commission_result_id
        JOIN payroll_runs p ON p.id = r.payroll_run_id
        WHERE l.kind = 2 AND p.company_id = ${companyId}::uuid AND p.status = ANY(${[...FROZEN]}::smallint[])
        GROUP BY r.employee_id),
      taken AS (
        SELECT e.employee_id, sum(l.amount) AS amount
        FROM payroll_lines l
        JOIN payroll_entries e ON e.id = l.payroll_entry_id
        JOIN payroll_runs p ON p.id = e.payroll_run_id
        JOIN payroll_line_categories c ON c.id = l.category_id
        WHERE l.source = 1 AND c.system_code = ${PayrollSystemCode.COMMISSION_REVERSAL}::smallint
          AND p.company_id = ${companyId}::uuid AND p.status = ANY(${[...FROZEN]}::smallint[])
        GROUP BY e.employee_id)
      SELECT owed.employee_id, (owed.amount - COALESCE(taken.amount, 0))::bigint AS outstanding
      FROM owed LEFT JOIN taken ON taken.employee_id = owed.employee_id
      WHERE owed.amount - COALESCE(taken.amount, 0) > 0
      LIMIT ${READ_ROW_CEILING + 1}::int`;
    return new Map(
      assertWithinCeiling(rows, 'payroll reversal carry').map((row) => [
        row.employee_id,
        row.outstanding,
      ]),
    );
  }

  /** The ids of the runs in status 3, 4, 5 — the `runs` group of the fingerprint. */
  async frozenRunIds(db: Tx, companyId: string): Promise<string[]> {
    const rows = await db.payroll_runs.findMany({
      where: { company_id: companyId, status: { in: [...FROZEN] } },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'payroll frozen runs').map((row) => row.id);
  }

  async insertEntries(db: Tx, rows: readonly EntryInsert[]): Promise<void> {
    for (const part of chunks(rows)) await db.payroll_entries.createMany({ data: part });
  }

  async insertResults(db: Tx, rows: readonly ResultInsert[]): Promise<void> {
    for (const part of chunks(rows)) await db.commission_results.createMany({ data: part });
  }

  async insertResultLines(db: Tx, rows: readonly ResultLineInsert[]): Promise<void> {
    for (const part of chunks(rows)) await db.commission_result_lines.createMany({ data: part });
  }

  async insertLines(db: Tx, rows: readonly LineInsert[]): Promise<void> {
    for (const part of chunks(rows)) await db.payroll_lines.createMany({ data: part });
  }

  /** Status 2 with the snapshot and the caller (payroll_runs_status_fields_chk wants all three). */
  async markCalculated(
    db: Tx,
    runId: string,
    input: { now: Date; userId: string; snapshot: unknown },
  ): Promise<void> {
    await db.$executeRaw`
      UPDATE payroll_runs
      SET status = ${PayrollRunStatus.CALCULATED}::smallint, calculated_at = ${input.now}::timestamptz,
          calculated_by_user_id = ${input.userId}::uuid,
          rules_snapshot = ${JSON.stringify(input.snapshot)}::jsonb, updated_at = ${input.now}::timestamptz
      WHERE id = ${runId}::uuid`;
  }
}
