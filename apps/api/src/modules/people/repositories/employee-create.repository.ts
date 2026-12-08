import { Injectable } from '@nestjs/common';
import { EmployeeStatus } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The rows a create writes (add-employee-management design D3 step 1): the employee and its first
// branch assignments. The `users` row is written by `auth` through the port UserAccounts.

export interface NewEmployee {
  readonly id: string;
  readonly companyId: string;
  readonly userId: string;
  readonly code: string;
  readonly nameMm: string;
  readonly nameEn: string | null | undefined;
  readonly phone: string | null | undefined;
  /** A Myanmar calendar date, `YYYY-MM-DD`. */
  readonly joinDate: string | null | undefined;
  readonly internalNotes: string | null | undefined;
}

export interface NewAssignment {
  readonly id: string;
  readonly branchId: string;
}

const utcMidnight = (day: string): Date => new Date(`${day}T00:00:00Z`);

@Injectable()
export class EmployeeCreateRepository {
  /**
   * The branches of the company among `ids`, locked `FOR SHARE` until commit (P1.EMP.02 · D3): a
   * deactivation of one of them waits and counts the new assignment. Sorted by id so two creates never
   * lock in opposite orders. Returns how many of the ids are branches of the company.
   */
  async lockBranchesShared(tx: Tx, companyId: string, ids: readonly string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM branches
      WHERE company_id = ${companyId}::uuid AND id = ANY(${[...ids]}::uuid[])
      ORDER BY id FOR SHARE`;
    return rows.length;
  }

  /** An ACTIVE employee, not public, with no rating and no earnings flag of its own. */
  async insert(tx: Tx, row: NewEmployee, at: Date): Promise<void> {
    await tx.employees.create({
      data: {
        id: row.id,
        company_id: row.companyId,
        user_id: row.userId,
        employee_code: row.code,
        name_mm: row.nameMm,
        name_en: row.nameEn ?? null,
        phone: row.phone ?? null,
        // A `date` column holds a Myanmar calendar date; Prisma writes it at UTC midnight.
        join_date:
          row.joinDate === undefined || row.joinDate === null ? null : utcMidnight(row.joinDate),
        internal_notes: row.internalNotes ?? null,
        status: EmployeeStatus.ACTIVE,
        public_profile: false,
        created_at: at,
        updated_at: at,
      },
    });
  }

  /** One open assignment per branch, starting `today` (a Myanmar calendar date). */
  async insertAssignments(
    tx: Tx,
    employeeId: string,
    rows: readonly NewAssignment[],
    today: string,
    at: Date,
  ): Promise<void> {
    if (rows.length === 0) return;
    await tx.employee_branches.createMany({
      data: rows.map((row) => ({
        id: row.id,
        employee_id: employeeId,
        branch_id: row.branchId,
        effective_from: utcMidnight(today),
        created_at: at,
        updated_at: at,
      })),
    });
  }
}
