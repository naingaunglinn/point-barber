import { Injectable } from '@nestjs/common';
import { EmployeeStatus, businessDateOf } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';

// Branch assignments (Part 1 — the people module owns employees and employee_branches): whether an
// employee is ACTIVE and assigned to a branch on a Myanmar calendar date (both ends inclusive); the
// assignments overlapping a range and the employee's status (add-schedule-patterns design D1).

/** A branch assignment as a period of Myanmar calendar dates; `effective_to` null = open. */
export interface AssignmentPeriod {
  readonly branch_id: string;
  readonly effective_from: string;
  readonly effective_to: string | null;
}

const dayOf = (date: string): Date => new Date(`${date}T00:00:00Z`);
const isoDate = (value: Date): string => businessDateOf(value);

@Injectable()
export class AssignmentsRepository {
  async activeAndAssigned(
    db: Tx,
    key: { employee_id: string; branch_id: string; date: string },
  ): Promise<boolean> {
    const day = new Date(`${key.date}T00:00:00Z`);
    const row = await db.employee_branches.findFirst({
      where: {
        employee_id: key.employee_id,
        branch_id: key.branch_id,
        effective_from: { lte: day },
        OR: [{ effective_to: null }, { effective_to: { gte: day } }],
        employees: { status: EmployeeStatus.ACTIVE },
      },
      select: { id: true },
    });
    return row !== null;
  }

  /** Assigned to the branch on the date — the assignment only, whatever the employee's status. */
  async assigned(
    db: Tx,
    key: { employee_id: string; branch_id: string; date: string },
  ): Promise<boolean> {
    const day = dayOf(key.date);
    const row = await db.employee_branches.findFirst({
      where: {
        employee_id: key.employee_id,
        branch_id: key.branch_id,
        effective_from: { lte: day },
        OR: [{ effective_to: null }, { effective_to: { gte: day } }],
      },
      select: { id: true },
    });
    return row !== null;
  }

  /**
   * The employees assigned to the branch on the date (both ends inclusive), any status — each once.
   * Bounded by the ceiling: no source caps the staff of a branch (CG-PERF-02 · kind C).
   */
  async assignedOn(db: Tx, key: { branch_id: string; date: string }): Promise<string[]> {
    const day = dayOf(key.date);
    const rows = await db.employee_branches.findMany({
      where: {
        branch_id: key.branch_id,
        effective_from: { lte: day },
        OR: [{ effective_to: null }, { effective_to: { gte: day } }],
      },
      select: { employee_id: true },
      distinct: ['employee_id'],
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'AssignmentsRepository.assignedOn').map(
      (row) => row.employee_id,
    );
  }

  /**
   * The employees assigned to any of the branches on the date (both ends inclusive), any status — each once
   * (add-leave-requests design D1: the employees a leave list reaches). Bounded by the ceiling.
   */
  async assignedToAny(
    db: Tx,
    key: { branch_ids: readonly string[]; date: string },
  ): Promise<string[]> {
    if (key.branch_ids.length === 0) return [];
    const day = dayOf(key.date);
    const rows = await db.employee_branches.findMany({
      where: {
        branch_id: { in: [...key.branch_ids] },
        effective_from: { lte: day },
        OR: [{ effective_to: null }, { effective_to: { gte: day } }],
      },
      select: { employee_id: true },
      distinct: ['employee_id'],
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'AssignmentsRepository.assignedToAny').map(
      (row) => row.employee_id,
    );
  }

  /**
   * The ids of the ACTIVE employees assigned to a branch on a date (both ends inclusive) — one query,
   * each id once. No source caps a branch's staff, so the read is bounded by the ceiling and fails
   * loudly above it (CG-PERF-02 · kind C).
   */
  async activeAssignedAt(db: Tx, key: { branch_id: string; date: string }): Promise<string[]> {
    const day = dayOf(key.date);
    const rows = await db.employee_branches.findMany({
      where: {
        branch_id: key.branch_id,
        effective_from: { lte: day },
        OR: [{ effective_to: null }, { effective_to: { gte: day } }],
        employees: { status: EmployeeStatus.ACTIVE },
      },
      select: { employee_id: true },
      take: READ_ROW_CEILING + 1,
    });
    const ids = assertWithinCeiling(rows, 'AssignmentsRepository.activeAssignedAt');
    return [...new Set(ids.map((row) => row.employee_id))];
  }

  /**
   * The employee's assignments overlapping `from` … `to` (both inclusive), ended ones included,
   * ordered by effective_from, created_at, id. No source caps how many assignments one employee has
   * over time, so the read is bounded by the ceiling and fails loudly above it (CG-PERF-02 · kind C).
   */
  async overlapping(
    db: Tx,
    key: { employee_id: string; from: string; to: string },
  ): Promise<AssignmentPeriod[]> {
    const rows = await db.employee_branches.findMany({
      where: {
        employee_id: key.employee_id,
        effective_from: { lte: dayOf(key.to) },
        OR: [{ effective_to: null }, { effective_to: { gte: dayOf(key.from) } }],
      },
      orderBy: [{ effective_from: 'asc' }, { created_at: 'asc' }, { id: 'asc' }],
      select: { branch_id: true, effective_from: true, effective_to: true },
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'AssignmentsRepository.overlapping').map((row) => ({
      branch_id: row.branch_id,
      effective_from: isoDate(row.effective_from),
      effective_to: row.effective_to === null ? null : isoDate(row.effective_to),
    }));
  }

  /** `employees.status` of the employee; null when there is no such employee. */
  async statusOf(db: Tx, employeeId: string): Promise<number | null> {
    const row = await db.employees.findUnique({
      where: { id: employeeId },
      select: { status: true },
    });
    return row?.status ?? null;
  }

  /** The names of the employees, by id (a page of leaves names at most `limit` of them). */
  async namesOf(
    db: Tx,
    ids: readonly string[],
  ): Promise<Map<string, { name_mm: string; name_en: string | null }>> {
    if (ids.length === 0) return new Map();
    const rows = await db.employees.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true, name_mm: true, name_en: true },
    });
    return new Map(rows.map((row) => [row.id, { name_mm: row.name_mm, name_en: row.name_en }]));
  }

  /** `employees.user_id` of the employee; null when there is no such employee. */
  async userIdOf(db: Tx, employeeId: string): Promise<string | null> {
    const row = await db.employees.findUnique({
      where: { id: employeeId },
      select: { user_id: true },
    });
    return row?.user_id ?? null;
  }

  /** The employees assigned to `branch_id` anywhere in `from` … `to`, whatever their status (P2.SHF.06). */
  async employeesAt(
    db: Tx,
    key: { branch_id: string; from: string; to: string },
  ): Promise<string[]> {
    const rows = await db.employee_branches.findMany({
      where: {
        branch_id: key.branch_id,
        effective_from: { lte: dayOf(key.to) },
        OR: [{ effective_to: null }, { effective_to: { gte: dayOf(key.from) } }],
      },
      distinct: ['employee_id'],
      orderBy: { employee_id: 'asc' },
      select: { employee_id: true },
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'AssignmentsRepository.employeesAt').map(
      (row) => row.employee_id,
    );
  }

  /**
   * Every assignment of `branch_id` overlapping `from` … `to` (both inclusive), ended ones included, with
   * its employee — the periods behind "assigned on date d" for many employees in one query (P2.SHF.01
   * leave blocks). Ordered by employee, effective_from, id; bounded by the ceiling.
   */
  async periodsAt(
    db: Tx,
    key: { branch_id: string; from: string; to: string },
  ): Promise<(AssignmentPeriod & { employee_id: string })[]> {
    const rows = await db.employee_branches.findMany({
      where: {
        branch_id: key.branch_id,
        effective_from: { lte: dayOf(key.to) },
        OR: [{ effective_to: null }, { effective_to: { gte: dayOf(key.from) } }],
      },
      orderBy: [{ employee_id: 'asc' }, { effective_from: 'asc' }, { id: 'asc' }],
      select: { employee_id: true, branch_id: true, effective_from: true, effective_to: true },
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'AssignmentsRepository.periodsAt').map((row) => ({
      employee_id: row.employee_id,
      branch_id: row.branch_id,
      effective_from: isoDate(row.effective_from),
      effective_to: row.effective_to === null ? null : isoDate(row.effective_to),
    }));
  }

  /** `employees.status` of each of `employeeIds` (those that exist) — one query. */
  async statusesOf(db: Tx, employeeIds: readonly string[]): Promise<Map<string, number>> {
    if (employeeIds.length === 0) return new Map();
    const rows = await db.employees.findMany({
      where: { id: { in: [...employeeIds] } },
      select: { id: true, status: true },
    });
    return new Map(rows.map((row) => [row.id, row.status]));
  }

  /** `id`, `employee_code` and `status` of each of `employeeIds` that exists, in one query (the payroll entries). */
  async statesOf(
    db: Tx,
    employeeIds: readonly string[],
  ): Promise<{ id: string; employee_code: string; status: number }[]> {
    if (employeeIds.length === 0) return [];
    return db.employees.findMany({
      where: { id: { in: [...employeeIds] } },
      select: { id: true, employee_code: true, status: true },
      orderBy: { id: 'asc' },
    });
  }

  /**
   * The assignments of `branch_id` overlapping `from` … `to` (both inclusive) of ACTIVE employees,
   * optionally of `employee_ids` only — one query behind "ACTIVE and assigned on date d" for the whole
   * range (add-availability-lookup design D4 query 5). Bounded by the ceiling.
   */
  async activePeriodsAt(
    db: Tx,
    key: { branch_id: string; from: string; to: string; employee_ids?: readonly string[] },
  ): Promise<(AssignmentPeriod & { employee_id: string })[]> {
    if (key.employee_ids?.length === 0) return [];
    const rows = await db.employee_branches.findMany({
      where: {
        branch_id: key.branch_id,
        ...(key.employee_ids === undefined ? {} : { employee_id: { in: [...key.employee_ids] } }),
        effective_from: { lte: dayOf(key.to) },
        OR: [{ effective_to: null }, { effective_to: { gte: dayOf(key.from) } }],
        employees: { status: EmployeeStatus.ACTIVE },
      },
      orderBy: [{ employee_id: 'asc' }, { effective_from: 'asc' }, { id: 'asc' }],
      select: { employee_id: true, branch_id: true, effective_from: true, effective_to: true },
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'AssignmentsRepository.activePeriodsAt').map((row) => ({
      employee_id: row.employee_id,
      branch_id: row.branch_id,
      effective_from: isoDate(row.effective_from),
      effective_to: row.effective_to === null ? null : isoDate(row.effective_to),
    }));
  }
}
