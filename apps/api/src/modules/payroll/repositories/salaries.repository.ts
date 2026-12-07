import { Injectable } from '@nestjs/common';
import { businessDateOf } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';
import type { SalaryRowView } from '../salaries/plan-salary-set.js';

// The salary rows (Part 5 — the payroll module owns employee_salaries · module-map). Dates are Myanmar
// calendar dates in `YYYY-MM-DD` outside this file and UTC-midnight `date` values inside it (design D3);
// amounts are bigint whole MMK, never a float (D-PLT-04). Nothing here is logged (P5-RULE-01).

export interface SalaryInsert {
  readonly id: string;
  readonly employee_id: string;
  readonly basic_salary_amount: bigint;
  readonly effective_from: string;
  readonly effective_to: string | null;
  readonly set_by_user_id: string;
  readonly note: string | null;
  readonly now: Date;
}

interface RawSalary {
  readonly id: string;
  readonly basic_salary_amount: bigint;
  readonly effective_from: Date;
  readonly effective_to: Date | null;
  readonly note: string | null;
}

const dateColumn = (value: string): Date => new Date(`${value}T00:00:00.000Z`);
const dateText = (value: Date): string => businessDateOf(value);

@Injectable()
export class SalariesRepository {
  /** The employee row `FOR UPDATE` (lock order of D1, step 2); false when there is no such employee. */
  async lockEmployee(tx: Tx, employeeId: string): Promise<boolean> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM employees WHERE id = ${employeeId}::uuid FOR UPDATE`;
    return rows.length > 0;
  }

  /**
   * The employee's non-archived rows `FOR UPDATE` in `effective_from` order (lock order of D1, step 3),
   * bounded by the read ceiling (CG-PERF-02).
   */
  async lockRows(tx: Tx, employeeId: string): Promise<SalaryRowView[]> {
    const rows = await tx.$queryRaw<RawSalary[]>`
      SELECT id, basic_salary_amount, effective_from, effective_to, note
      FROM employee_salaries
      WHERE employee_id = ${employeeId}::uuid AND archived_at IS NULL
      ORDER BY effective_from ASC, id ASC
      LIMIT ${READ_ROW_CEILING + 1}
      FOR UPDATE`;
    return assertWithinCeiling(rows, 'salaries.lockRows').map((row) => ({
      id: row.id,
      basic_salary_amount: row.basic_salary_amount,
      effective_from: dateText(row.effective_from),
      effective_to: row.effective_to === null ? null : dateText(row.effective_to),
      note: row.note,
    }));
  }

  async insert(tx: Tx, row: SalaryInsert) {
    return tx.employee_salaries.create({
      data: {
        id: row.id,
        employee_id: row.employee_id,
        basic_salary_amount: row.basic_salary_amount,
        effective_from: dateColumn(row.effective_from),
        effective_to: row.effective_to === null ? null : dateColumn(row.effective_to),
        set_by_user_id: row.set_by_user_id,
        note: row.note,
        created_at: row.now,
        updated_at: row.now,
      },
    });
  }

  /** The in-place update of the same start date: amount, note, `set_by`; the row keeps its end. */
  async update(
    tx: Tx,
    id: string,
    change: {
      readonly basic_salary_amount: bigint;
      readonly note: string | null;
      readonly set_by_user_id: string;
      readonly now: Date;
    },
  ) {
    return tx.employee_salaries.update({
      where: { id },
      data: {
        basic_salary_amount: change.basic_salary_amount,
        note: change.note,
        set_by_user_id: change.set_by_user_id,
        updated_at: change.now,
      },
    });
  }

  /** Closes a row (or moves its end): one `UPDATE` of `effective_to`. */
  async close(tx: Tx, id: string, effectiveTo: string, now: Date): Promise<void> {
    await tx.employee_salaries.update({
      where: { id },
      data: { effective_to: dateColumn(effectiveTo), updated_at: now },
    });
  }
}
