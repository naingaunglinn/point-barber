import { Injectable } from '@nestjs/common';
import {
  CommissionPlanStatus,
  ErrorCode,
  type PlanAssignment,
  type PlanAssignmentCreate,
  type PlanAssignmentUpdate,
  businessDateOf,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { isAssignmentOverlap } from '../../../common/database/errors.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { isUuid, uuidV7 } from '../../../common/http/uuid-v7.js';
import {
  Assignments,
  BranchCodes,
  CurrentCompany,
  DisplayNames,
  PeopleDirectory,
} from '../../people/index.js';
import { Audit, AuditReads } from '../../platform/index.js';
import { blankToNull } from '../plans/commission-plan-writes.js';
import { CommissionRegistry } from '../ports/commission-registry.js';
import { AssignmentLock } from '../repositories/assignment-lock.js';
import { CommissionPlansRepository } from '../repositories/commission-plans.repository.js';
import {
  type AssignmentRecord,
  EmployeeCommissionPlansRepository,
} from '../repositories/employee-commission-plans.repository.js';
import { CommissionAssignmentReads } from './commission-assignment-reads.js';

// P5.CPA.02 – 04 — set, update and withdraw (add-commission-plans design D4 · D5). Every write takes its
// locks first, in the order of D4: the payroll lock (through the port), the employee advisory lock, the plan
// row `FOR SHARE`, then the employee's rows `FOR UPDATE`; the checks come after them. Dates are `YYYY-MM-DD`
// strings in this file (they sort as dates); the table holds `date` values.

export const ASSIGN = 'commission.assign';
export const ASSIGNMENT_UPDATE = 'commission.assignment_update';
export const ASSIGNMENT_WITHDRAW = 'commission.assignment_withdraw';
export const ASSIGNMENT_ENTITY = 'employee_commission_plans';

const FAR = '9999-12-31';
const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);
const iso = (day: Date): string => businessDateOf(day);
const dayOf = (day: string): Date => new Date(`${day}T00:00:00Z`);
const endOf = (row: AssignmentRecord): string | null =>
  row.effective_to === null ? null : iso(row.effective_to);

/** `day` moved by `delta` days (UTC arithmetic on a calendar date). */
function shift(day: string, delta: number): string {
  const moved = dayOf(day);
  moved.setUTCDate(moved.getUTCDate() + delta);
  return iso(moved);
}

/** The audit image of an assignment row: ids and dates as plain JSON. */
function image(row: AssignmentRecord): Record<string, unknown> {
  return {
    employee_id: row.employee_id,
    commission_plan_id: row.commission_plan_id,
    branch_id: row.branch_id,
    effective_from: iso(row.effective_from),
    effective_to: endOf(row),
    note: row.note,
  };
}

export interface SetResult {
  readonly assignment: PlanAssignment;
  readonly created: boolean;
}

export interface WithdrawResult {
  readonly withdrawn_id: string;
  readonly previous: PlanAssignment | null;
}

@Injectable()
export class CommissionAssignments {
  constructor(
    private readonly repository: EmployeeCommissionPlansRepository,
    private readonly plans: CommissionPlansRepository,
    private readonly reads: CommissionAssignmentReads,
    private readonly registry: CommissionRegistry,
    private readonly lock: AssignmentLock,
    private readonly company: CurrentCompany,
    private readonly names: DisplayNames,
    private readonly branches: BranchCodes,
    private readonly branchAssignments: Assignments,
    private readonly auditReads: AuditReads,
    private readonly audit: Audit,
    private readonly clock: Clock,
    private readonly directory: PeopleDirectory,
  ) {}

  /**
   * Sets the row of (employee, scope) that starts on `effective_from`: the same start updates it in place
   * (200), otherwise the row effective on that day is closed the day before and a new row is inserted (201).
   */
  async set(tx: Tx, body: PlanAssignmentCreate): Promise<SetResult> {
    const from = body.effective_from;
    const sentTo = body.effective_to;
    if (typeof sentTo === 'string' && sentTo < from) {
      throw new ProblemException(ErrorCode.VALIDATION, 400, {
        errors: [{ field: 'effective_to', code: 'too_small' }],
      });
    }
    const branchId = body.branch_id ?? null;
    const now = this.clock.now();
    await this.assertNotOwn(body.employee_id);
    await this.registry.payrollLock.assertOpenFrom(tx, from);
    await this.lock.acquire(tx, body.employee_id);
    await this.checkTargets(tx, body, branchId, from, { plan: true, branch: true });
    await this.repository.lockKeyRows(tx, body.employee_id);
    const rows = await this.repository.activeRows(tx, body.employee_id);
    const keyRows = rows.filter((row) => row.branch_id === branchId);
    const same = keyRows.find((row) => iso(row.effective_from) === from);
    const next = keyRows.find((row) => iso(row.effective_from) > from);
    const explicit = typeof sentTo === 'string' ? sentTo : null;
    if (explicit !== null && next !== undefined && explicit >= iso(next.effective_from)) {
      throw new ProblemException(ErrorCode.ASSIGNMENT_OVERLAP, 409);
    }
    const bounded = next === undefined ? null : shift(iso(next.effective_from), -1);
    const end = same !== undefined && sentTo === undefined ? endOf(same) : (explicit ?? bounded);
    this.assertNoScopeConflict(rows, branchId, from, end);
    try {
      return same === undefined
        ? await this.insert(tx, body, { branchId, from, end, now, keyRows })
        : await this.updateInPlace(tx, same, body, end, now);
    } catch (error) {
      if (isAssignmentOverlap(error)) throw new ProblemException(ErrorCode.ASSIGNMENT_OVERLAP, 409);
      throw error;
    }
  }

  /** 404 for an unknown employee, plan or branch; 422 `plan_inactive`; 422 `not_assigned_to_branch`. */
  private async checkTargets(
    tx: Tx,
    body: Pick<PlanAssignmentCreate, 'employee_id' | 'commission_plan_id'>,
    branchId: string | null,
    from: string,
    changed: { readonly plan: boolean; readonly branch: boolean },
  ): Promise<void> {
    const plan = await this.plans.lockForShare(
      tx,
      await this.company.id(tx),
      body.commission_plan_id,
    );
    const employee = await this.names.refsOfEmployees([body.employee_id], 'my');
    if (plan === null || !employee.has(body.employee_id)) throw notFound();
    if (changed.branch && branchId !== null && !(await this.branches.allExist(tx, [branchId]))) {
      throw notFound();
    }
    if (
      changed.plan &&
      (plan.status !== CommissionPlanStatus.ACTIVE || plan.archived_at !== null)
    ) {
      throw new ProblemException(ErrorCode.PLAN_INACTIVE, 422);
    }
    if (
      changed.branch &&
      branchId !== null &&
      !(await this.branchAssignments.isActiveAndAssigned(tx, {
        employee_id: body.employee_id,
        branch_id: branchId,
        date: from,
      }))
    ) {
      throw new ProblemException(ErrorCode.NOT_ASSIGNED_TO_BRANCH, 422);
    }
  }

  /** An all-branch row and a branch row of one employee never share a day (the exclusion cannot see it). */
  private assertNoScopeConflict(
    rows: readonly AssignmentRecord[],
    branchId: string | null,
    from: string,
    end: string | null,
  ): void {
    const clash = rows.some(
      (row) =>
        (branchId === null ? row.branch_id !== null : row.branch_id === null) &&
        iso(row.effective_from) <= (end ?? FAR) &&
        (endOf(row) ?? FAR) >= from,
    );
    if (clash) throw new ProblemException(ErrorCode.ASSIGNMENT_SCOPE_CONFLICT, 409);
  }

  private async insert(
    tx: Tx,
    body: PlanAssignmentCreate,
    at: {
      readonly branchId: string | null;
      readonly from: string;
      readonly end: string | null;
      readonly now: Date;
      readonly keyRows: readonly AssignmentRecord[];
    },
  ): Promise<SetResult> {
    const callerId = RequestContext.current()?.user_id;
    if (callerId === undefined) throw new Error('no signed-in caller in the request context');
    const before = at.keyRows.filter((row) => iso(row.effective_from) < at.from);
    const prev = before[before.length - 1];
    const closing = prev !== undefined && (endOf(prev) ?? FAR) >= at.from ? prev : null;
    // The exclusion is checked per statement: the row that is effective on the new day is closed first.
    if (closing !== null) {
      await this.repository.updateFields(
        tx,
        closing.id,
        { effective_to: dayOf(shift(at.from, -1)) },
        at.now,
      );
    }
    const row = await this.repository.insert(
      tx,
      {
        id: uuidV7(at.now.getTime()),
        employee_id: body.employee_id,
        commission_plan_id: body.commission_plan_id,
        branch_id: at.branchId,
        effective_from: dayOf(at.from),
        effective_to: at.end === null ? null : dayOf(at.end),
        assigned_by_user_id: callerId,
        note: blankToNull(body.note),
      },
      at.now,
    );
    await this.audit.emit({
      action: ASSIGN,
      entity_type: ASSIGNMENT_ENTITY,
      entity_id: row.id,
      branch_id: null,
      before: null,
      after: {
        ...image(row),
        closed_previous:
          closing === null ? null : { id: closing.id, effective_to_before: endOf(closing) },
      },
    });
    return { assignment: await this.one(tx, row), created: true };
  }

  private async updateInPlace(
    tx: Tx,
    same: AssignmentRecord,
    body: PlanAssignmentCreate,
    end: string | null,
    now: Date,
  ): Promise<SetResult> {
    const note = body.note === undefined ? same.note : blankToNull(body.note);
    const changed =
      same.commission_plan_id !== body.commission_plan_id ||
      same.note !== note ||
      endOf(same) !== end;
    if (!changed) {
      this.audit.skip();
      return { assignment: await this.one(tx, same), created: false };
    }
    const row = await this.repository.updateFields(
      tx,
      same.id,
      {
        commission_plan_id: body.commission_plan_id,
        effective_to: end === null ? null : dayOf(end),
        note,
      },
      now,
    );
    await this.audit.emit({
      action: ASSIGNMENT_UPDATE,
      entity_type: ASSIGNMENT_ENTITY,
      entity_id: row.id,
      branch_id: null,
      before: image(same),
      after: image(row),
    });
    return { assignment: await this.one(tx, row), created: false };
  }

  /**
   * P5.CPA.03 — ends, reopens or corrects one row. The plan and the branch change only while the row is
   * unused (409 `assignment_in_use`, checked after the locks); the dated checks use the days the change
   * touches, so a note-only change inside a frozen period passes (spec "End an assignment").
   */
  async update(tx: Tx, id: string, body: PlanAssignmentUpdate): Promise<PlanAssignment> {
    const peek = isUuid(id) ? await this.repository.findIncludingArchived(tx, id) : null;
    if (peek === null || peek.archived_at !== null) throw notFound();
    const from = iso(peek.effective_from);
    if (typeof body.effective_to === 'string' && body.effective_to < from) {
      throw new ProblemException(ErrorCode.VALIDATION, 400, {
        errors: [{ field: 'effective_to', code: 'too_small' }],
      });
    }
    await this.assertNotOwn(peek.employee_id);
    const planId = body.commission_plan_id ?? peek.commission_plan_id;
    const branchId = body.branch_id === undefined ? peek.branch_id : body.branch_id;
    const changed = {
      plan: planId !== peek.commission_plan_id,
      branch: branchId !== peek.branch_id,
    };
    const oldEnd = endOf(peek);
    const newEnd = body.effective_to === undefined ? oldEnd : body.effective_to;
    // The first day whose coverage changes: a moved end touches the days after the earlier of the two ends.
    const touched: string[] = [];
    if (changed.plan || changed.branch) touched.push(from);
    if (newEnd !== oldEnd && (oldEnd !== null || newEnd !== null)) {
      touched.push(
        shift(
          oldEnd === null
            ? (newEnd as string)
            : newEnd === null
              ? oldEnd
              : oldEnd < newEnd
                ? oldEnd
                : newEnd,
          1,
        ),
      );
    }
    let frozen: ProblemException | null = null;
    try {
      await this.registry.payrollLock.assertOpenFrom(tx, touched.sort()[0] ?? FAR);
    } catch (error) {
      if (!(error instanceof ProblemException)) throw error;
      frozen = error;
    }
    await this.lock.acquire(tx, peek.employee_id);
    await this.checkTargets(
      tx,
      { employee_id: peek.employee_id, commission_plan_id: planId },
      branchId,
      from,
      changed,
    );
    await this.repository.lockKeyRows(tx, peek.employee_id);
    const row = await this.repository.findIncludingArchived(tx, id);
    if (row === null || row.archived_at !== null) throw notFound();
    if (row.updated_at.getTime() !== new Date(body.expected_updated_at).getTime()) {
      throw new ProblemException(ErrorCode.CONFLICT, 409);
    }
    if (row.commission_plan_id !== peek.commission_plan_id || row.branch_id !== peek.branch_id) {
      throw new ProblemException(ErrorCode.CONFLICT, 409);
    }
    if ((changed.plan || changed.branch) && (await this.registry.usage.usedIds(tx, [id])).has(id)) {
      throw new ProblemException(ErrorCode.ASSIGNMENT_IN_USE, 409);
    }
    if (frozen !== null) throw frozen;
    const others = (await this.repository.activeRows(tx, row.employee_id)).filter(
      (other) => other.id !== id,
    );
    const clash = others.some(
      (other) =>
        other.branch_id === branchId &&
        iso(other.effective_from) <= (newEnd ?? FAR) &&
        (endOf(other) ?? FAR) >= from,
    );
    if (clash) throw new ProblemException(ErrorCode.ASSIGNMENT_OVERLAP, 409);
    this.assertNoScopeConflict(others, branchId, from, newEnd);
    const note = body.note === undefined ? row.note : blankToNull(body.note);
    if (!changed.plan && !changed.branch && newEnd === oldEnd && note === row.note) {
      this.audit.skip();
      return this.one(tx, row);
    }
    try {
      const saved = await this.repository.updateFields(
        tx,
        id,
        {
          commission_plan_id: planId,
          branch_id: branchId,
          effective_to: newEnd === null ? null : dayOf(newEnd),
          note,
        },
        this.clock.now(),
      );
      await this.audit.emit({
        action: ASSIGNMENT_UPDATE,
        entity_type: ASSIGNMENT_ENTITY,
        entity_id: id,
        branch_id: null,
        before: image(row),
        after: image(saved),
      });
      return await this.one(tx, saved);
    } catch (error) {
      if (isAssignmentOverlap(error)) throw new ProblemException(ErrorCode.ASSIGNMENT_OVERLAP, 409);
      throw error;
    }
  }

  /** P5-RULE-18 · C11 — a write on the caller's own employee record is 422 `self_action`, before any lock. */
  private async assertNotOwn(employeeId: string): Promise<void> {
    const userId = RequestContext.current()?.user_id;
    if (userId === undefined) throw new Error('no signed-in caller in the request context');
    const own = await this.directory.employeeOfUser(userId);
    if (own?.id === employeeId) throw new ProblemException(ErrorCode.SELF_ACTION, 422);
  }

  /**
   * Archives the row (never deletes it) and gives the previous row its own end back (design D5 step 3). A
   * repeat on an archived row is 200 with the same answer and writes no audit row.
   */
  async withdraw(tx: Tx, id: string, reason: string | null | undefined): Promise<WithdrawResult> {
    const why = reason?.trim() ?? '';
    if (why === '') throw new ProblemException(ErrorCode.REASON_REQUIRED, 400);
    const callerId = RequestContext.current()?.user_id;
    if (callerId === undefined) throw new Error('no signed-in caller in the request context');
    const peek = isUuid(id) ? await this.repository.findIncludingArchived(tx, id) : null;
    if (peek === null) throw notFound();
    await this.assertNotOwn(peek.employee_id);
    // The payroll lock comes first (D4), but a used row is answered 409 before 423: keep the refusal.
    let frozen: ProblemException | null = null;
    try {
      await this.registry.payrollLock.assertOpenFrom(tx, iso(peek.effective_from));
    } catch (error) {
      if (!(error instanceof ProblemException)) throw error;
      frozen = error;
    }
    await this.lock.acquire(tx, peek.employee_id);
    await this.repository.lockKeyRows(tx, peek.employee_id);
    const row = await this.repository.findIncludingArchived(tx, id);
    if (row === null) throw notFound();
    const rows = await this.repository.activeRows(tx, row.employee_id);
    if (row.archived_at !== null) return this.repeat(tx, row, rows);
    if ((await this.registry.usage.usedIds(tx, [id])).has(id)) {
      throw new ProblemException(ErrorCode.ASSIGNMENT_IN_USE, 409);
    }
    if (frozen !== null) throw frozen;
    const from = iso(row.effective_from);
    const keyRows = rows.filter((other) => other.id !== id && other.branch_id === row.branch_id);
    const prev = keyRows.find((other) => endOf(other) === shift(from, -1));
    const closed = prev === undefined ? null : await this.closedPrevious(tx, row.id, prev.id);
    const now = this.clock.now();
    // Archive first, then re-link: the reverse order is refused by the exclusion constraint.
    await this.repository.archive(tx, id, { user_id: callerId, reason: why }, now);
    let previous: AssignmentRecord | null = null;
    if (prev !== undefined && closed !== null) {
      const next = keyRows.find((other) => iso(other.effective_from) > from);
      const limit = next === undefined ? null : shift(iso(next.effective_from), -1);
      const own = closed.effective_to_before;
      const restored = own === null || (limit !== null && limit < own) ? limit : own;
      previous = await this.repository.relinkPrevious(
        tx,
        prev.id,
        restored === null ? null : dayOf(restored),
        now,
      );
    }
    await this.audit.emit({
      action: ASSIGNMENT_WITHDRAW,
      entity_type: ASSIGNMENT_ENTITY,
      entity_id: id,
      branch_id: null,
      before: image(row),
      after: { archived_at: now, previous_id: previous?.id ?? null },
      reason: why,
    });
    return {
      withdrawn_id: id,
      previous: previous === null ? null : await this.one(tx, previous),
    };
  }

  /**
   * `closed_previous` of the `commission.assign` audit row of the withdrawn row, when it names `prevId`. A
   * missing audit row or member is a 500 and nothing changes: no guess (spec "The audit row is missing").
   */
  private async closedPrevious(
    tx: Tx,
    id: string,
    prevId: string,
  ): Promise<{ effective_to_before: string | null } | null> {
    const after = await this.auditReads.appAfterImage(tx, ASSIGNMENT_ENTITY, id, ASSIGN);
    if (after === null || !('closed_previous' in after)) {
      throw new Error(`no commission.assign audit row with closed_previous for assignment ${id}`);
    }
    const closed = after['closed_previous'] as {
      id?: string;
      effective_to_before?: string | null;
    } | null;
    if (closed === null || closed.id !== prevId) return null;
    return { effective_to_before: closed.effective_to_before ?? null };
  }

  /** A repeat: the answer of the first call; `previous` is the row it named (from its audit row). */
  private async repeat(
    tx: Tx,
    row: AssignmentRecord,
    rows: readonly AssignmentRecord[],
  ): Promise<WithdrawResult> {
    this.audit.skip();
    const after = await this.auditReads.appAfterImage(
      tx,
      ASSIGNMENT_ENTITY,
      row.id,
      ASSIGNMENT_WITHDRAW,
    );
    const previousId = typeof after?.['previous_id'] === 'string' ? after['previous_id'] : null;
    const previous = rows.find((other) => other.id === previousId);
    return {
      withdrawn_id: row.id,
      previous: previous === undefined ? null : await this.one(tx, previous),
    };
  }

  private async one(tx: Tx, row: AssignmentRecord): Promise<PlanAssignment> {
    const [dto] = await this.reads.present(tx, [row]);
    if (dto === undefined) throw new Error('assignment DTO missing');
    return dto;
  }
}
