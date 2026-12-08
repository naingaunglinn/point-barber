import { Injectable } from '@nestjs/common';
import { businessDateOf } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The `employee_branches` rows of the assign and end writes (add-employee-management design D3 step 4).

const BRANCH = {
  id: true,
  code: true,
  name_mm: true,
  name_en: true,
  phone: true,
  status: true,
  is_public: true,
} as const;

/** One assignment as the API answers it (`BranchAssignment`), dates as Myanmar calendar dates. */
export interface AssignmentRow {
  readonly id: string;
  readonly employee_id: string;
  readonly branch: {
    readonly id: string;
    readonly code: string;
    readonly name_mm: string;
    readonly name_en: string | null;
    readonly phone: string | null;
    readonly status: 0 | 1;
    readonly is_public: boolean;
  };
  readonly effective_from: string;
  readonly effective_to: string | null;
}

const dayOf = (date: string): Date => new Date(`${date}T00:00:00Z`);

@Injectable()
export class EmployeeAssignmentsRepository {
  /** The branch row locked `FOR SHARE` until commit (add-branch-management D3), with its status; null when none. */
  async lockBranch(tx: Tx, branchId: string): Promise<{ readonly status: number } | null> {
    const rows = await tx.$queryRaw<{ status: number }[]>`
      SELECT status FROM branches WHERE id = ${branchId}::uuid FOR SHARE`;
    return rows[0] ?? null;
  }

  /** The branches the employee is assigned to on `date` (both ends inclusive), each once, by id. */
  async activeBranchIds(tx: Tx, employeeId: string, date: string): Promise<string[]> {
    const rows = await tx.employee_branches.findMany({
      where: {
        employee_id: employeeId,
        effective_from: { lte: dayOf(date) },
        OR: [{ effective_to: null }, { effective_to: { gte: dayOf(date) } }],
      },
      select: { branch_id: true },
      orderBy: { branch_id: 'asc' },
      distinct: ['branch_id'],
    });
    return rows.map((row) => row.branch_id);
  }

  /** An open row of the branch, or a row of it that starts on `from` (F-P1-04 · design D3). */
  async conflicts(tx: Tx, key: { employeeId: string; branchId: string; from: string }) {
    const row = await tx.employee_branches.findFirst({
      where: {
        employee_id: key.employeeId,
        branch_id: key.branchId,
        OR: [{ effective_to: null }, { effective_from: dayOf(key.from) }],
      },
      select: { id: true },
    });
    return row !== null;
  }

  async insert(
    tx: Tx,
    row: { id: string; employeeId: string; branchId: string; from: string },
    at: Date,
  ): Promise<void> {
    await tx.employee_branches.create({
      data: {
        id: row.id,
        employee_id: row.employeeId,
        branch_id: row.branchId,
        effective_from: dayOf(row.from),
        created_at: at,
        updated_at: at,
      },
    });
  }

  /** The employee's assignments that have no end date (P1.EMP.05), by start date then id. */
  async openOf(
    tx: Tx,
    employeeId: string,
  ): Promise<{ id: string; branch_id: string; effective_from: string }[]> {
    const rows = await tx.employee_branches.findMany({
      where: { employee_id: employeeId, effective_to: null },
      select: { id: true, branch_id: true, effective_from: true },
      orderBy: [{ effective_from: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => ({ ...row, effective_from: businessDateOf(row.effective_from) }));
  }

  async setEnd(tx: Tx, id: string, to: string, at: Date): Promise<void> {
    await tx.employee_branches.update({
      where: { id },
      data: { effective_to: dayOf(to), updated_at: at },
    });
  }

  /** The assignment with its branch; null for an id that is none. */
  async find(tx: Tx, id: string): Promise<AssignmentRow | null> {
    const row = await tx.employee_branches.findUnique({
      where: { id },
      select: {
        id: true,
        employee_id: true,
        effective_from: true,
        effective_to: true,
        branches: { select: BRANCH },
      },
    });
    if (row === null) return null;
    return {
      id: row.id,
      employee_id: row.employee_id,
      branch: { ...row.branches, status: row.branches.status as 0 | 1 },
      effective_from: businessDateOf(row.effective_from),
      effective_to: row.effective_to === null ? null : businessDateOf(row.effective_to),
    };
  }
}
