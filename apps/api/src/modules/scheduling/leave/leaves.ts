import { Injectable } from '@nestjs/common';
import {
  DayPortion,
  EmployeeStatus,
  ErrorCode,
  type Leave,
  type LeaveAffectedBooking,
  type LeaveApproveBody,
  type LeaveCancelBody,
  type LeaveCreateBody,
  type LeavePage,
  type LeaveRejectBody,
  type LeaveUpdateBody,
  type LeavesQuery,
  type MyLeavesQuery,
  LeaveStatus,
  leaveEarliestStart,
  leaveStartRule,
  todayMmt,
} from '@point/shared';

import { type Scope, reaches } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { decodeCursor, encodeCursor } from '../../../common/http/cursor.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { PayrollLock } from '../../payroll/index.js';
import { PeopleDirectory } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import { AttendanceDetector } from '../attendance/attendance-detector.js';
import { type LeaveDetailRow, LeavesRepository } from '../repositories/leaves.repository.js';
import { sameMillisecond } from '../leave-types/leave-type-rules.js';
import { LeaveTypes } from '../leave-types/leave-types.js';
import { LeaveAffected } from './leave-affected.js';
import { LEAVE_EVENT, LeaveEvents } from './leave-events.js';
import { LeaveNotifier } from './leave-notifier.js';
import { type LeaveRange, redetectDates, unionDates } from './leave-dates.js';
import { toLeave } from './leave-mapper.js';

// The leave service (add-leave-requests design D1): the two lists (P2.LV.01 / 02), the create and the edit
// (P2.LV.03 / 05), the cancel and the two decisions (P2.LV.06 – 08) and the reads of one leave (P2.LV.04 / 09).
// Every write is one `TransactionRunner.run` whose steps follow the order of design D5: the payroll lock (3.14),
// the row locks and the re-evaluation after them (3.13), the re-detection (3.15), the audit row; the events (4.1)
// follow the audit row, and the notifications (4.2) are sent after the commit, best effort.

/** The audit actions of the five writes (P2-RULE-12). */
export const LEAVE_REQUEST = 'leave.request';
export const LEAVE_UPDATE = 'leave.update';
export const LEAVE_CANCEL = 'leave.cancel';
export const LEAVE_APPROVE = 'leave.approve';
export const LEAVE_REJECT = 'leave.reject';

/** The caller of a leave write: their user and their own employee. */
export interface LeaveActor {
  readonly user_id: string;
  readonly employee_id: string;
}

const EMPTY: LeavePage = { items: [], next_cursor: null, total: null };

/** MORNING and AFTERNOON are one date only (D-LV-03 · D-LV-05 · P2.LV.03): 422 `half_day_single_date`. */
function assertHalfDay(portion: number, start: string, end: string): void {
  if (portion !== DayPortion.FULL && start !== end) {
    throw new ProblemException(ErrorCode.HALF_DAY_SINGLE_DATE, 422);
  }
}

/** `start_date` before the bound → 400 `validation` with the field error `too_small` (D8 · LR3). */
function assertStartBound(start: string, earliest: string): void {
  const issue = leaveStartRule(start, earliest);
  if (issue !== null) throw new ProblemException(ErrorCode.VALIDATION, 400, { errors: [issue] });
}

/** A REJECTED leave is not cancelled (P2.LV.06 · LR1 = A): 422 `leave_not_pending`; PENDING and APPROVED are. */
function assertDecidable(row: Pick<LeaveDetailRow, 'status'>): void {
  if (row.status === LeaveStatus.REJECTED) {
    throw new ProblemException(ErrorCode.LEAVE_NOT_PENDING, 422);
  }
}

/** Only a PENDING leave is edited (P2.LV.05): 422 `leave_not_pending`. */
function assertPending(row: Pick<LeaveDetailRow, 'status'>): void {
  if (row.status !== LeaveStatus.PENDING) {
    throw new ProblemException(ErrorCode.LEAVE_NOT_PENDING, 422);
  }
}

interface PageQuery {
  readonly status?: readonly number[] | undefined;
  readonly cursor?: string | undefined;
  readonly limit: number;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
}

const ENTITY = 'leaves';
const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);

/** The members an edit may change — the members of the audit row's before / after (P2-RULE-12). */
const EDITABLE = ['leave_type_id', 'start_date', 'end_date', 'day_portion', 'reason'] as const;

@Injectable()
export class Leaves {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rows: LeavesRepository,
    private readonly directory: PeopleDirectory,
    private readonly clock: Clock,
    private readonly runner: TransactionRunner,
    private readonly audit: Audit,
    private readonly leaveTypes: LeaveTypes,
    private readonly affected: LeaveAffected,
    private readonly payrollLock: PayrollLock,
    private readonly detector: AttendanceDetector,
    private readonly leaveEvents: LeaveEvents,
    private readonly notifier: LeaveNotifier,
  ) {}

  /**
   * P2.LV.01 — the leaves of the employees assigned today at a branch in `scope` (every employee at company
   * scope). `branch_id` outside the scope is an empty page, answered without a query; `employee_id` narrows
   * the same set.
   */
  async list(query: LeavesQuery, scope: Scope): Promise<LeavePage> {
    const today = todayMmt(this.clock.now());
    let employeeIds: string[] | null = null;
    if (query.branch_id !== undefined) {
      if (!reaches(scope, query.branch_id)) return EMPTY;
      employeeIds = await this.directory.employeesAssignedTo(this.prisma, [query.branch_id], today);
    } else if (!scope.all) {
      employeeIds = await this.directory.employeesAssignedTo(
        this.prisma,
        [...scope.branchIds],
        today,
      );
    }
    if (query.employee_id !== undefined) {
      const wanted = query.employee_id;
      employeeIds = employeeIds === null ? [wanted] : employeeIds.filter((id) => id === wanted);
    }
    return this.page(query, employeeIds);
  }

  /** P2.LV.02 — the leaves whose employee is the caller's, whoever requested them. */
  listOwn(employeeId: string, query: MyLeavesQuery): Promise<LeavePage> {
    return this.page(query, [employeeId]);
  }

  /** The payroll lock for every date the write touches (P5-RULE-10): 423 `payroll_finalized`, nothing written. */
  private assertOpenPeriod(
    tx: Tx,
    employeeId: string,
    ranges: readonly LeaveRange[],
  ): Promise<void> {
    return this.payrollLock.assertNotFinalized(tx, {
      employee_ids: [employeeId],
      dates: unionDates(ranges),
    });
  }

  /** The row lock is taken: when an edit changed the dates meanwhile, the period check runs again (re-entrant, D5). */
  private async assertLockedDates(
    tx: Tx,
    before: LeaveRange,
    locked: Pick<LeaveDetailRow, 'employee_id' | 'start_date' | 'end_date'>,
  ): Promise<LeaveRange> {
    const now = { start: locked.start_date, end: locked.end_date };
    if (now.start !== before.start || now.end !== before.end) {
      await this.assertOpenPeriod(tx, locked.employee_id, [now]);
    }
    return now;
  }

  /** Leave on today or earlier asks attendance to detect those dates again, in the same transaction (P5-RULE-14). */
  private async redetect(
    tx: Tx,
    employeeId: string,
    ranges: readonly LeaveRange[],
    today: string,
    actor: LeaveActor,
  ): Promise<void> {
    const dates = redetectDates(ranges, today);
    if (dates.length === 0) return;
    await this.detector.redetect(tx, {
      employee_id: employeeId,
      dates,
      actor_user_id: actor.user_id,
    });
  }

  private async page(query: PageQuery, employeeIds: readonly string[] | null): Promise<LeavePage> {
    const rows = await this.rows.page(this.prisma, {
      employee_ids: employeeIds,
      statuses: query.status ?? null,
      from: query.from ?? null,
      to: query.to ?? null,
      after: query.cursor === undefined ? null : decodeCursor(query.cursor),
      limit: query.limit,
    });
    const shown = rows.slice(0, query.limit);
    const names = await this.directory.employeeNames(
      this.prisma,
      shown.map((row) => row.employee_id),
    );
    const items = shown.flatMap((row) => {
      const employee = names.get(row.employee_id);
      return employee === undefined ? [] : [toLeave(row, employee)];
    });
    const last = shown.at(-1);
    return {
      items,
      next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last.id) : null,
      total: null,
    };
  }

  // ———— built by the later parts ————

  /**
   * P2.LV.03 — design D5: the day-portion rule (422), the start bound (400), the employee ACTIVE (422), the type
   * locked `FOR SHARE` (404), the INSERT (409 under the EXCLUDE), the affected bookings, the audit row.
   * `opts.earliestStart` defaults to today − 7; `add-attendance-records` passes its own bound, or `null` for no bound
   * at all (P5-RULE-16 · design D9: no finalized payroll period yet).
   */
  async create(
    body: LeaveCreateBody,
    actor: LeaveActor,
    opts: { readonly earliestStart?: string | null } = {},
  ): Promise<Leave> {
    const leave = await this.runner.run((tx) => this.createIn(tx, body, actor, opts));
    await this.notifier.requested(leave, actor);
    return leave;
  }

  /**
   * The body of {@link create} inside the caller's transaction, for a write that makes a leave as one step of its own
   * (the exceptions board's `create_leave`, add-attendance-records design D9). It does not notify: the caller does,
   * with {@link notifyRequested}, once its transaction has committed.
   */
  async createIn(
    tx: Tx,
    body: LeaveCreateBody,
    actor: LeaveActor,
    opts: { readonly earliestStart?: string | null } = {},
  ): Promise<Leave> {
    const now = this.clock.now();
    assertHalfDay(body.day_portion, body.start_date, body.end_date);
    if (opts.earliestStart !== null) {
      assertStartBound(body.start_date, opts.earliestStart ?? leaveEarliestStart(todayMmt(now)));
    }
    const employeeId = body.employee_id ?? actor.employee_id;
    const status = await this.directory.statusOf(tx, employeeId);
    if (status === null) throw notFound();
    if (status !== EmployeeStatus.ACTIVE) {
      throw new ProblemException(ErrorCode.EMPLOYEE_INACTIVE, 422);
    }
    await this.assertOpenPeriod(tx, employeeId, [{ start: body.start_date, end: body.end_date }]);
    if ((await this.leaveTypes.lockActive(tx, body.leave_type_id)) === null) throw notFound();
    const id = uuidV7(now.getTime());
    const reason = body.reason ?? null;
    await this.rows.insert(tx, {
      id,
      employee_id: employeeId,
      leave_type_id: body.leave_type_id,
      start_date: body.start_date,
      end_date: body.end_date,
      day_portion: body.day_portion,
      reason,
      requested_by_user_id: actor.user_id,
      at: now,
    });
    await this.redetect(
      tx,
      employeeId,
      [{ start: body.start_date, end: body.end_date }],
      todayMmt(now),
      actor,
    );
    await this.audit.emit({
      action: LEAVE_REQUEST,
      entity_type: ENTITY,
      entity_id: id,
      employee_id: employeeId,
      before: null,
      after: {
        leave_type_id: body.leave_type_id,
        start_date: body.start_date,
        end_date: body.end_date,
        day_portion: body.day_portion,
        status: LeaveStatus.PENDING,
        reason,
      },
    });
    await this.leaveEvents.collect(tx, LEAVE_EVENT.requested, {
      id,
      employee_id: employeeId,
      status: LeaveStatus.PENDING,
      start_date: body.start_date,
      end_date: body.end_date,
    });
    return this.view(tx, id, true);
  }

  /** The notification of a leave made through {@link createIn}, sent after the caller's transaction committed. */
  notifyRequested(leave: Leave, actor: LeaveActor): Promise<void> {
    return this.notifier.requested(leave, actor);
  }

  /**
   * P2.LV.05 — design D5: PENDING only (422), the create rules on the merged result (the bound only when
   * `start_date` changes, the type only when it changes), then the row locked and the stale check (409) — which
   * also proves the dates read before the lock are current — and the status once more.
   */
  update(id: string, body: LeaveUpdateBody, actor: LeaveActor): Promise<Leave> {
    return this.runner.run(async (tx) => {
      const now = this.clock.now();
      const stored = await this.rows.findById(tx, id);
      if (stored === null) throw notFound();
      assertPending(stored);
      const merged = {
        leave_type_id: body.leave_type_id ?? stored.leave_type_id,
        start_date: body.start_date ?? stored.start_date,
        end_date: body.end_date ?? stored.end_date,
        day_portion: body.day_portion ?? stored.day_portion,
        reason: body.reason === undefined ? stored.reason : body.reason,
      };
      if (merged.end_date < merged.start_date) {
        throw new ProblemException(ErrorCode.VALIDATION, 400, {
          errors: [{ field: 'end_date', code: ErrorCode.END_BEFORE_START }],
        });
      }
      assertHalfDay(merged.day_portion, merged.start_date, merged.end_date);
      if (merged.start_date !== stored.start_date) {
        assertStartBound(merged.start_date, leaveEarliestStart(todayMmt(now)));
      }
      const oldRange = { start: stored.start_date, end: stored.end_date };
      const newRange = { start: merged.start_date, end: merged.end_date };
      await this.assertOpenPeriod(tx, stored.employee_id, [oldRange, newRange]);
      if (
        merged.leave_type_id !== stored.leave_type_id &&
        (await this.leaveTypes.lockActive(tx, merged.leave_type_id)) === null
      ) {
        throw notFound();
      }
      const locked = await this.rows.lockById(tx, id);
      if (locked === null) throw notFound();
      if (!sameMillisecond(locked.updated_at, body.expected_updated_at)) {
        throw new ProblemException(ErrorCode.CONFLICT, 409);
      }
      assertPending(locked);
      await this.rows.updateMembers(tx, id, merged, now);
      await this.redetect(tx, locked.employee_id, [oldRange, newRange], todayMmt(now), actor);
      const changed = EDITABLE.filter((member) => merged[member] !== locked[member]);
      await this.audit.emit({
        action: LEAVE_UPDATE,
        entity_type: ENTITY,
        entity_id: id,
        employee_id: locked.employee_id,
        before: Object.fromEntries(changed.map((member) => [member, locked[member]])),
        after: Object.fromEntries(changed.map((member) => [member, merged[member]])),
      });
      await this.leaveEvents.collect(tx, LEAVE_EVENT.requested, {
        id,
        employee_id: locked.employee_id,
        status: LeaveStatus.PENDING,
        start_date: merged.start_date,
        end_date: merged.end_date,
      });
      return this.view(tx, id, false);
    });
  }

  /** The leave as it is answered (LR6): its type's names, its employee's, and — when asked — its bookings. */
  private async view(db: Tx, id: string, withAffected: boolean): Promise<Leave> {
    const row = await this.rows.findById(db, id);
    if (row === null) throw notFound();
    const employee = (await this.directory.employeeNames(db, [row.employee_id])).get(
      row.employee_id,
    );
    if (employee === undefined) throw notFound();
    return toLeave(row, employee, withAffected ? await this.affected.of(db, row) : undefined);
  }

  /**
   * P2.LV.06 — behind the policy `leave.cancel` (design D3, called first by the handler): a CANCELLED leave is a
   * repeat (200, no audit row), a REJECTED one is 422, else the row is locked, the status is read again and the
   * leave is CANCELLED. `note` goes to the audit row only.
   */
  async cancel(
    id: string,
    body: LeaveCancelBody,
    actor: LeaveActor,
    recheckApproved: () => Promise<void> = () => Promise.resolve(),
  ): Promise<Leave> {
    let written = false;
    const leave = await this.runner.run(async (tx) => {
      written = false;
      const now = this.clock.now();
      const found = await this.rows.findById(tx, id);
      if (found === null) throw notFound();
      if (found.status === LeaveStatus.CANCELLED) return this.repeat(tx, id, false);
      assertDecidable(found);
      const range = { start: found.start_date, end: found.end_date };
      await this.assertOpenPeriod(tx, found.employee_id, [range]);
      const locked = await this.rows.lockById(tx, id);
      if (locked === null) throw notFound();
      if (locked.status === LeaveStatus.CANCELLED) return this.repeat(tx, id, false);
      assertDecidable(locked);
      // D5: a leave that was PENDING at the policy check and was approved meanwhile is re-checked with the policy
      // of an APPROVED leave (`leave.approve`) — the requester's cancel then answers 403, as a later one would.
      if (locked.status === LeaveStatus.APPROVED) await recheckApproved();
      const current = await this.assertLockedDates(tx, range, locked);
      await this.rows.cancel(tx, id, { cancelled_by_user_id: actor.user_id, at: now });
      await this.redetect(tx, locked.employee_id, [current], todayMmt(now), actor);
      await this.audit.emit({
        action: LEAVE_CANCEL,
        entity_type: ENTITY,
        entity_id: id,
        employee_id: locked.employee_id,
        before: { status: locked.status },
        after: { status: LeaveStatus.CANCELLED },
        reason: body.note ?? null,
      });
      await this.leaveEvents.collect(tx, LEAVE_EVENT.cancelled, {
        id,
        employee_id: locked.employee_id,
        status: LeaveStatus.CANCELLED,
        start_date: current.start,
        end_date: current.end,
      });
      written = true;
      return this.view(tx, id, false);
    });
    if (written) await this.notifier.cancelled(leave, actor);
    return leave;
  }

  /** P2.LV.07 — a PENDING leave is APPROVED; the 200 carries its affected bookings (P2-RULE-09). */
  approve(id: string, body: LeaveApproveBody, actor: LeaveActor): Promise<Leave> {
    return this.decide(id, LeaveStatus.APPROVED, LEAVE_APPROVE, body.decision_note ?? null, actor);
  }

  /** P2.LV.08 — a PENDING leave is REJECTED with its note (required by the schema). */
  reject(id: string, body: LeaveRejectBody, actor: LeaveActor): Promise<Leave> {
    return this.decide(id, LeaveStatus.REJECTED, LEAVE_REJECT, body.decision_note, actor);
  }

  /**
   * Design D5 — approve / reject: the caller's own leave → 422 `self_approval`, then a leave already in the
   * target state → 200 unchanged with no audit row (LR1 = A), any other state but PENDING → 422, the row
   * locked and the state read again, the UPDATE, the audit row (`reason` = the note).
   */
  private async decide(
    id: string,
    target: typeof LeaveStatus.APPROVED | typeof LeaveStatus.REJECTED,
    action: string,
    note: string | null,
    actor: LeaveActor,
  ): Promise<Leave> {
    const withBookings = target === LeaveStatus.APPROVED;
    let written = false;
    const leave = await this.runner.run(async (tx) => {
      written = false;
      const now = this.clock.now();
      const found = await this.rows.findById(tx, id);
      if (found === null) throw notFound();
      if (found.employee_id === actor.employee_id) {
        throw new ProblemException(ErrorCode.SELF_APPROVAL, 422);
      }
      if (found.status === target) return this.repeat(tx, id, withBookings);
      assertPending(found);
      const range = { start: found.start_date, end: found.end_date };
      await this.assertOpenPeriod(tx, found.employee_id, [range]);
      const locked = await this.rows.lockById(tx, id);
      if (locked === null) throw notFound();
      if (locked.status === target) return this.repeat(tx, id, withBookings);
      assertPending(locked);
      const current = await this.assertLockedDates(tx, range, locked);
      await this.rows.decide(tx, id, {
        status: target,
        decided_by_user_id: actor.user_id,
        decision_note: note,
        at: now,
      });
      await this.redetect(tx, locked.employee_id, [current], todayMmt(now), actor);
      await this.audit.emit({
        action,
        entity_type: ENTITY,
        entity_id: id,
        employee_id: locked.employee_id,
        before: { status: LeaveStatus.PENDING },
        after: { status: target },
        reason: note,
      });
      await this.leaveEvents.collect(tx, LEAVE_EVENT.decided, {
        id,
        employee_id: locked.employee_id,
        status: target,
        start_date: current.start,
        end_date: current.end,
      });
      written = true;
      return this.view(tx, id, withBookings);
    });
    if (written) await this.notifier.decided(leave, actor);
    return leave;
  }

  /** A repeat answered 200 with the row unchanged: no audit row, no event (LR1 = A). */
  private repeat(tx: Tx, id: string, withAffected: boolean): Promise<Leave> {
    this.audit.skip();
    return this.view(tx, id, withAffected);
  }

  /** P2.LV.04 — the leave with its affected bookings; the access guard has decided who may read it. */
  get(id: string): Promise<Leave> {
    return this.view(this.prisma, id, true);
  }

  /** P2.LV.09 — `{ items }`, `[]` for a leave that covers no time. */
  async affectedBookings(id: string): Promise<{ items: LeaveAffectedBooking[] }> {
    const row = await this.rows.findById(this.prisma, id);
    if (row === null) throw notFound();
    return { items: await this.affected.of(this.prisma, row) };
  }
}
