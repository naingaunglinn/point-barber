import { Injectable } from '@nestjs/common';
import {
  type AttendanceException,
  AttendanceExceptionStatus,
  ErrorCode,
  type Leave,
  LeaveStatus,
  type ResolveBody,
  plusDays,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { PayrollLock } from '../../payroll/index.js';
import { PeopleDirectory } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import {
  type OwnExceptionRow,
  AttendanceExceptionsRepository,
} from '../repositories/attendance-exceptions.repository.js';
import { LeavesRepository } from '../repositories/leaves.repository.js';
import { Leaves } from '../leave/leaves.js';
import { AttendanceExceptionView } from './exception-view.js';
import { AttendanceGuardrails } from './attendance-guardrails.js';
import { AttendanceLock } from './attendance-lock.js';
import { callerEmployee } from './caller.js';

// P5.EXC.02 — one manager resolves another's exception (P5-RULE-16 · add-attendance-records design D2 / D9 · AR5 ★ ·
// AR6 ★): EXCUSED (reason), CONFIRMED (reason optional), VOID (reason), LEAVE (an existing leave that covers the date, or a
// new one made for the employee) and OPEN (the undo). One transaction in the order of D2: the exception → not one's own →
// the leave that is named (422) → the payroll freeze (423) → the attendance key → the row `FOR UPDATE` → the twin check
// (409) → the write → the audit row. The same status again answers 200 unchanged, with no audit row.

export const ATTENDANCE_EXCEPTION_RESOLVE = 'attendance.exception_resolve';
const ATTENDANCE_EXCEPTION_ENTITY = 'attendance_exceptions';

/** The members of an exception the audit row keeps. */
const stateOf = (row: OwnExceptionRow) => ({
  status: row.status,
  resolution_reason: row.resolution_reason,
  leave_id: row.leave_id,
});

const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);

@Injectable()
export class ExceptionResolver {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly clock: Clock,
    private readonly exceptions: AttendanceExceptionsRepository,
    private readonly leaveRows: LeavesRepository,
    private readonly leaves: Leaves,
    private readonly payrollLock: PayrollLock,
    private readonly people: PeopleDirectory,
    private readonly guardrails: AttendanceGuardrails,
    private readonly lock: AttendanceLock,
    private readonly view: AttendanceExceptionView,
    private readonly audit: Audit,
  ) {}

  async resolve(id: string, body: ResolveBody): Promise<AttendanceException> {
    const actor = callerEmployee();
    const made: { leave: Leave | null } = { leave: null };
    const answer = await this.runner.run(async (tx) => {
      const now = this.clock.now();
      const first = await this.exceptions.byId(tx, id);
      if (first === null) throw notFound();
      this.guardrails.assertNotSelf(first.employee_id);
      if (body.create_leave != null) await this.assertMayCreateLeave(first.employee_id);
      if (body.leave_id != null) await this.assertCovers(tx, first, body.leave_id);

      await this.guardrails.freeze(tx, first.employee_id, [first.business_date]);
      await this.lock.acquire(tx, first.employee_id);
      let row = await this.exceptions.lockById(tx, id);
      if (row === null) throw notFound();

      let leaveId = body.leave_id ?? null;
      if (body.create_leave != null) {
        // Part 2's create runs its own checks and its own re-detection, which may void this very exception (D9):
        // it is read again under its lock and the resolution below is the final state.
        const bound = await this.payrollLock.lastFinalizedEnd(tx);
        const leave = await this.leaves.createIn(
          tx,
          {
            employee_id: row.employee_id,
            leave_type_id: body.create_leave.leave_type_id,
            start_date: row.business_date,
            end_date: row.business_date,
            day_portion: body.create_leave.day_portion,
          },
          actor,
          { earliestStart: bound === null ? null : plusDays(bound, 1) },
        );
        made.leave = leave;
        leaveId = leave.id;
        row = await this.exceptions.lockById(tx, id);
        if (row === null) throw notFound();
      } else if (row.status === body.status && row.leave_id === leaveId) {
        this.audit.skip();
        return this.present(tx, row);
      }

      if (
        row.status === AttendanceExceptionStatus.VOID &&
        body.status !== AttendanceExceptionStatus.VOID &&
        (await this.exceptions.hasLiveTwin(tx, row))
      ) {
        throw new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
      }
      const before = stateOf(row);
      const reason =
        body.status === AttendanceExceptionStatus.OPEN ||
        body.status === AttendanceExceptionStatus.LEAVE
          ? null
          : (body.reason ?? null);
      await this.exceptions.resolve(tx, id, {
        status: body.status,
        resolved_by_user_id: actor.user_id,
        resolution_reason: reason,
        leave_id: body.status === AttendanceExceptionStatus.LEAVE ? leaveId : null,
        at: now,
      });
      const updated = await this.exceptions.byId(tx, id);
      if (updated === null) throw notFound();
      await this.audit.emit({
        action: ATTENDANCE_EXCEPTION_RESOLVE,
        entity_type: ATTENDANCE_EXCEPTION_ENTITY,
        entity_id: id,
        branch_id: updated.branch_id,
        reason,
        before,
        after: stateOf(updated),
      });
      return this.present(tx, updated);
    });
    // The new leave's notification goes out once the whole resolution has committed (as `Leaves.create` does).
    if (made.leave !== null) await this.leaves.notifyRequested(made.leave, actor);
    return answer;
  }

  /**
   * `create_leave` needs `leave.create` over the employee, by the rule of Part 2's own leave create (P1-RULE-11 ·
   * owner AR12 = A): the employee's active branches, one of them covered, or an employee with none at company scope
   * only. Not covered is 403 `forbidden` with `context.required`; an employee that does not exist is 404.
   */
  private async assertMayCreateLeave(employeeId: string): Promise<void> {
    const target = await this.people.employeeTarget(employeeId);
    if (target === null) throw notFound();
    const grants = RequestContext.current()?.grants;
    const reach = (branchId: string): boolean => grants?.covers('leave.create', branchId) === true;
    const covered =
      target.branch_ids.length === 0
        ? grants?.isCompany('leave.create') === true
        : target.match === 'all'
          ? target.branch_ids.every(reach)
          : target.branch_ids.some(reach);
    if (!covered) {
      throw new ProblemException(ErrorCode.FORBIDDEN, 403, {
        context: { required: 'leave.create' },
      });
    }
  }

  /** A PENDING or APPROVED leave of the employee whose dates hold the exception's date (422 `leave_not_covering`). */
  private async assertCovers(tx: Tx, row: OwnExceptionRow, leaveId: string): Promise<void> {
    const leave = await this.leaveRows.coverOf(tx, leaveId);
    const standing =
      leave !== null &&
      (leave.status === LeaveStatus.PENDING || leave.status === LeaveStatus.APPROVED);
    if (
      leave === null ||
      !standing ||
      leave.employee_id !== row.employee_id ||
      leave.start_date > row.business_date ||
      row.business_date > leave.end_date
    ) {
      throw new ProblemException(ErrorCode.LEAVE_NOT_COVERING, 422);
    }
  }

  private async present(tx: Tx, row: OwnExceptionRow): Promise<AttendanceException> {
    const [item] = await this.view.many(tx, [row], {
      from: row.business_date,
      to: row.business_date,
    });
    if (item === undefined) throw notFound();
    return item;
  }
}
