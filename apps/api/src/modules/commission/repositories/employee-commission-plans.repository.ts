import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';
import type { TierRow } from '../dto/commission-dto.js';

// Table `employee_commission_plans`, written only by `commission` (ADR-001 rule 1 · CG-ARCH-02 · design D1 ·
// D5): `activeRows` and the reads built on it filter `archived_at IS NULL`, so a list cannot forget the
// filter; the one read that sees an archived row is `findIncludingArchived` (the repeat of a withdraw).
// Every set read asks for `take: READ_ROW_CEILING + 1` and passes through `assertWithinCeiling` (CG-PERF-02).

/** An assignment row as the services read it; `effective_*` are `date` values (UTC midnight). */
export interface AssignmentRecord {
  readonly id: string;
  readonly employee_id: string;
  readonly commission_plan_id: string;
  readonly branch_id: string | null;
  readonly effective_from: Date;
  readonly effective_to: Date | null;
  readonly assigned_by_user_id: string;
  readonly note: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly archived_at: Date | null;
}

/** An assignment with its plan and the plan's tiers in `tier_order` (the reads of design D3 and the preview). */
export interface AssignmentWithPlan extends AssignmentRecord {
  readonly plan: {
    readonly id: string;
    readonly name_mm: string;
    readonly name_en: string | null;
    readonly tiers: readonly TierRow[];
  };
}

/** The filters of the period read: the days `from`..`to`, one employee set, one branch-scope row set. */
export interface PeriodFilter {
  readonly from: Date;
  readonly to: Date;
  readonly employee_ids?: readonly string[];
  /** Only the rows of this branch (an all-branch row is not returned). */
  readonly branch_id?: string;
}

const ROW = {
  id: true,
  employee_id: true,
  commission_plan_id: true,
  branch_id: true,
  effective_from: true,
  effective_to: true,
  assigned_by_user_id: true,
  note: true,
  created_at: true,
  updated_at: true,
  archived_at: true,
} as const;

/** The filters of P5.CPA.01; `today` is the Myanmar business date as a `date` value. */
export interface AssignmentFilter {
  readonly employee_id?: string;
  readonly commission_plan_id?: string;
  readonly branch_id?: string;
  readonly active_on?: Date;
  readonly include_ended: boolean;
  readonly today: Date;
}

export interface AssignmentInsert {
  readonly id: string;
  readonly employee_id: string;
  readonly commission_plan_id: string;
  readonly branch_id: string | null;
  readonly effective_from: Date;
  readonly effective_to: Date | null;
  readonly assigned_by_user_id: string;
  readonly note: string | null;
}

const WITH_PLAN = {
  ...ROW,
  commission_plans: {
    select: {
      id: true,
      name_mm: true,
      name_en: true,
      commission_plan_tiers: {
        orderBy: { tier_order: 'asc' },
        select: { tier_order: true, from_amount: true, to_amount: true, rate_percent: true },
        take: 11,
      },
    },
  },
} as const;

const withPlan = ({
  commission_plans: { commission_plan_tiers: tiers, ...plan },
  ...row
}: AssignmentRecord & {
  commission_plans: {
    id: string;
    name_mm: string;
    name_en: string | null;
    commission_plan_tiers: TierRow[];
  };
}): AssignmentWithPlan => ({ ...row, plan: { ...plan, tiers } });

@Injectable()
export class EmployeeCommissionPlansRepository {
  /** The non-archived rows of one employee (both scopes) by `effective_from`, then `id` — the only read of the key. */
  async activeRows(tx: Tx, employeeId: string): Promise<AssignmentRecord[]> {
    const rows = await tx.employee_commission_plans.findMany({
      where: { employee_id: employeeId, archived_at: null },
      orderBy: [{ effective_from: 'asc' }, { id: 'asc' }],
      select: ROW,
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'employee commission plans of one employee');
  }

  /** Design D4 step 4: the employee's non-archived rows `FOR UPDATE`, ordered by `id`. */
  async lockKeyRows(tx: Tx, employeeId: string): Promise<void> {
    await tx.$queryRaw`
      SELECT id FROM employee_commission_plans
      WHERE employee_id = ${employeeId}::uuid AND archived_at IS NULL
      ORDER BY id
      FOR UPDATE`;
  }

  /** One row by id, archived or not; null when it does not exist. */
  findIncludingArchived(tx: Tx, id: string): Promise<AssignmentRecord | null> {
    return tx.employee_commission_plans.findUnique({ where: { id }, select: ROW });
  }

  /** P5.CPA.01 — never an archived row; `effective_from` descending, then `id`. */
  async list(tx: Tx, filter: AssignmentFilter): Promise<AssignmentRecord[]> {
    const day = filter.active_on;
    const rows = await tx.employee_commission_plans.findMany({
      where: {
        archived_at: null,
        ...(filter.employee_id === undefined ? {} : { employee_id: filter.employee_id }),
        ...(filter.commission_plan_id === undefined
          ? {}
          : { commission_plan_id: filter.commission_plan_id }),
        ...(filter.branch_id === undefined ? {} : { branch_id: filter.branch_id }),
        ...(day === undefined
          ? filter.include_ended
            ? {}
            : { OR: [{ effective_to: null }, { effective_to: { gte: filter.today } }] }
          : {
              effective_from: { lte: day },
              OR: [{ effective_to: null }, { effective_to: { gte: day } }],
            }),
      },
      orderBy: [{ effective_from: 'desc' }, { id: 'asc' }],
      select: ROW,
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'employee commission plans list');
  }

  /**
   * Design D3 `assignmentsInPeriod` and the preview: the non-archived rows overlapping `from`..`to`, with plan
   * and tiers, by `employee_id`, `effective_from`, `id`.
   */
  async inPeriod(tx: Tx, filter: PeriodFilter): Promise<AssignmentWithPlan[]> {
    const rows = await tx.employee_commission_plans.findMany({
      where: {
        archived_at: null,
        effective_from: { lte: filter.to },
        OR: [{ effective_to: null }, { effective_to: { gte: filter.from } }],
        ...(filter.employee_ids === undefined
          ? {}
          : { employee_id: { in: [...filter.employee_ids] } }),
        ...(filter.branch_id === undefined ? {} : { branch_id: filter.branch_id }),
      },
      orderBy: [{ employee_id: 'asc' }, { effective_from: 'asc' }, { id: 'asc' }],
      select: WITH_PLAN,
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'employee commission plans of a period').map(withPlan);
  }

  /**
   * Design D3 `assignmentOn`: the non-archived rows of the employee effective on `date` that cover `branchId`,
   * the branch row first (the two scopes never overlap, D5, so at most two rows exist).
   */
  async onDate(
    tx: Tx,
    employeeId: string,
    branchId: string,
    date: Date,
  ): Promise<AssignmentWithPlan[]> {
    const rows = await tx.employee_commission_plans.findMany({
      where: {
        employee_id: employeeId,
        archived_at: null,
        effective_from: { lte: date },
        AND: [
          { OR: [{ effective_to: null }, { effective_to: { gte: date } }] },
          { OR: [{ branch_id: null }, { branch_id: branchId }] },
        ],
      },
      orderBy: [{ branch_id: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
      select: WITH_PLAN,
      take: 2,
    });
    return rows.map(withPlan);
  }

  /** P5.COM.03 — the current and future rows of one plan, `effective_from` then `id`. */
  async currentOfPlan(tx: Tx, planId: string, today: Date): Promise<AssignmentRecord[]> {
    const rows = await tx.employee_commission_plans.findMany({
      where: {
        commission_plan_id: planId,
        archived_at: null,
        OR: [{ effective_to: null }, { effective_to: { gte: today } }],
      },
      orderBy: [{ effective_from: 'asc' }, { id: 'asc' }],
      select: ROW,
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'employee commission plans of a plan');
  }

  async insert(tx: Tx, row: AssignmentInsert, now: Date): Promise<AssignmentRecord> {
    return tx.employee_commission_plans.create({
      data: { ...row, created_at: now, updated_at: now },
      select: ROW,
    });
  }

  /** The members a set in place, a PATCH or a re-link writes; `updated_at` always moves (API-IDEM-04). */
  async updateFields(
    tx: Tx,
    id: string,
    fields: {
      readonly commission_plan_id?: string;
      readonly branch_id?: string | null;
      readonly effective_to?: Date | null;
      readonly note?: string | null;
    },
    now: Date,
  ): Promise<AssignmentRecord> {
    return tx.employee_commission_plans.update({
      where: { id },
      data: { ...fields, updated_at: now },
      select: ROW,
    });
  }

  /** Withdraw step 1 (design D5): the row is archived, never deleted. */
  async archive(
    tx: Tx,
    id: string,
    by: { readonly user_id: string; readonly reason: string },
    now: Date,
  ): Promise<void> {
    await tx.employee_commission_plans.update({
      where: { id },
      data: {
        archived_at: now,
        archived_by_user_id: by.user_id,
        archive_reason: by.reason,
        updated_at: now,
      },
      select: { id: true },
    });
  }

  /** Withdraw step 2: the previous row gets its own end back (same statement as any end change). */
  relinkPrevious(
    tx: Tx,
    id: string,
    effectiveTo: Date | null,
    now: Date,
  ): Promise<AssignmentRecord> {
    return this.updateFields(tx, id, { effective_to: effectiveTo }, now);
  }
}
