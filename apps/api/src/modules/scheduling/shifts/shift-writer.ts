import { Injectable } from '@nestjs/common';
import {
  type ShiftArchive,
  type ShiftCreate,
  type ShiftUpdate,
  type ShiftWritten,
  ErrorCode,
  businessDateOf,
  mmtInstant,
  mmtTimeOfDay,
  toMmtIso,
} from '@point/shared';

import type { GrantSet } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { PayrollLock } from '../../payroll/index.js';
import { Assignments } from '../../people/index.js';
import { Audit, SettingsReader, SiteContent } from '../../platform/index.js';
import { AttendanceDetector } from '../attendance/attendance-detector.js';
import { BookingsOutsideShift } from '../bookings/bookings-outside-shift.js';
import { ScheduleLock } from '../patterns/schedule-lock.js';
import { type DayShift, ShiftWritesRepository } from '../repositories/shift-writes.repository.js';
import { SHIFT_SOURCE } from '../repositories/shifts.repository.js';
import { convertible, ManualDay } from './manual-day.js';
import { ScheduleEvents } from './schedule-events.js';
import type { ChangedShift } from './shift-generator.js';
import { assignedOn, crossBranchGap } from './shift-checks.js';
import { ShiftDateWindow } from './shift-date-window.js';
import { shiftAudit, toShift } from './shift-dto.js';

// The single-day shift writes P2.SHF.03 / 04 / 05 (add-schedule-roster design D3 — API-IDEM-06 order:
// payroll → schedule → rows), in one READ COMMITTED transaction:
//   1. The schema (400) ran in the pipe; a single sent time is checked against the stored one here.
//   2. Load (update / archive): the shift by id; `today` = the Myanmar date of the clock.
//   3. ShiftDateWindow → 422 `outside_window { from, to }` (owners RS1 / RS2).
//   4. Own shift: the caller's own employee and a date ≤ today → 422 `self_action` (owner C11).
//   5. PayrollLock → 423 `payroll_finalized` (the first lock of the transaction).
//   6. ScheduleLock — every check that reads other rows runs after it.
//   7. The date's shifts FOR UPDATE; a stale `expected_updated_at` or an archived shift → 409 `conflict`;
//      archiving an archived shift → unchanged; then the RX1 check — the branches of the date's other
//      active PATTERN shifts, which step 9 converts, must be covered by the route's code (owner RX1 = B).
//   8. Assignment of the branch on the date → 422 `not_assigned_to_branch`; the cross-branch gap →
//      422 `cross_branch_gap { needed, actual, after_segment }`.
//   9. Write, then ManualDay.convert; a 23P01 from `schedule_shifts_no_overlap` surfaces as 409
//      `shift_overlap` and rolls everything back.
//  10. A date ≤ today → AttendanceDetector.redetect.   11. BookingsOutsideShift → `warnings[]`.
//  12. Audit, `schedule.changed` per touched branch room and the employee's user room, the `barbers` tag
//      for today.
// Steps 3 – 4 depend only on the request, the loaded row and the clock, so they run before the locks.

export const SHIFT_CREATE = 'shift.create';
export const SHIFT_UPDATE = 'shift.update';
export const SHIFT_ARCHIVE = 'shift.archive';

type Operation =
  | { readonly kind: 'create'; readonly body: ShiftCreate }
  | { readonly kind: 'update'; readonly id: string; readonly body: ShiftUpdate }
  | { readonly kind: 'archive'; readonly id: string; readonly body: ShiftArchive };

/** The route's code per operation (design D2). */
const ROUTE_CODE = {
  create: 'schedule.create',
  update: 'schedule.update',
  archive: 'schedule.delete',
} as const;

export interface ShiftCaller {
  readonly grants: GrantSet;
  readonly employee_id: string | undefined;
}

const forbidden = (required: string): ProblemException =>
  new ProblemException(ErrorCode.FORBIDDEN, 403, { context: { required } });

const notFound = (): ProblemException => new ProblemException(ErrorCode.NOT_FOUND, 404);

/** Both times of the stored shift, `HH:mm` Myanmar Time, with those the request sent over them. */
function timesOf(
  stored: DayShift,
  body: ShiftUpdate,
): { readonly start_time: string; readonly end_time: string } {
  return {
    start_time: body.start_time ?? mmtTimeOfDay(stored.starts_at),
    end_time: body.end_time ?? mmtTimeOfDay(stored.ends_at),
  };
}

@Injectable()
export class ShiftWriter {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly clock: Clock,
    private readonly settings: SettingsReader,
    private readonly payroll: PayrollLock,
    private readonly lock: ScheduleLock,
    private readonly rows: ShiftWritesRepository,
    private readonly manual: ManualDay,
    private readonly assignments: Assignments,
    private readonly detector: AttendanceDetector,
    private readonly outsideShift: BookingsOutsideShift,
    private readonly audit: Audit,
    private readonly events: ScheduleEvents,
    private readonly site: SiteContent,
  ) {}

  create(body: ShiftCreate, caller: ShiftCaller): Promise<ShiftWritten> {
    return this.run({ kind: 'create', body }, caller);
  }

  update(id: string, body: ShiftUpdate, caller: ShiftCaller): Promise<ShiftWritten> {
    return this.run({ kind: 'update', id, body }, caller);
  }

  archive(id: string, body: ShiftArchive, caller: ShiftCaller): Promise<ShiftWritten> {
    return this.run({ kind: 'archive', id, body }, caller);
  }

  private run(op: Operation, caller: ShiftCaller): Promise<ShiftWritten> {
    const code = ROUTE_CODE[op.kind];
    return this.runner.run(async (tx) => {
      const now = this.clock.now();
      const today = businessDateOf(now);
      const {
        'booking.advance_window_days': windowDays,
        'schedule.cross_branch_gap_minutes': gap,
      } = await this.settings.effective([
        'booking.advance_window_days',
        'schedule.cross_branch_gap_minutes',
      ]);

      // 2. Load.
      const loaded = op.kind === 'create' ? null : await this.rows.find(tx, op.id);
      if (op.kind !== 'create' && loaded === null) throw notFound();
      const employeeId = op.kind === 'create' ? op.body.employee_id : (loaded?.employee_id ?? '');
      const date = op.kind === 'create' ? op.body.shift_date : (loaded?.shift_date ?? '');

      // A move needs the code for the new branch too (RS6 = A); a single time is read against the stored.
      if (op.kind === 'update' && loaded !== null) {
        const { branch_id: to } = op.body;
        if (to !== undefined && to !== loaded.branch_id && !caller.grants.covers(code, to)) {
          throw forbidden(code);
        }
        const times = timesOf(loaded, op.body);
        if (times.end_time <= times.start_time) {
          throw new ProblemException(ErrorCode.VALIDATION, 400, {
            errors: [{ field: 'end_time', code: ErrorCode.END_BEFORE_START }],
          });
        }
      }

      // 3 – 4. Window and own shift.
      const outside = ShiftDateWindow.check(
        op.kind === 'create' ? 'create' : 'update',
        date,
        today,
        windowDays,
      );
      if (outside !== null) {
        throw new ProblemException(ErrorCode.OUTSIDE_WINDOW, 422, {
          context: { from: outside.from, to: outside.to },
        });
      }
      if (employeeId === caller.employee_id && date <= today) {
        throw new ProblemException(ErrorCode.SELF_ACTION, 422);
      }

      // 5 – 6. Locks.
      await this.payroll.assertNotFinalized(tx, { employee_ids: [employeeId], dates: [date] });
      await this.lock.acquire(tx, employeeId);

      // 7. The date's rows.
      const day = await this.rows.day(tx, employeeId, date);
      const current = loaded === null ? null : (day.find((row) => row.id === loaded.id) ?? null);
      if (op.kind !== 'create' && current === null) throw notFound();
      if (op.kind === 'update' && current !== null) {
        const stale = Date.parse(op.body.expected_updated_at) !== current.updated_at.getTime();
        if (current.archived_at !== null || stale) {
          throw new ProblemException(ErrorCode.CONFLICT, 409);
        }
      }
      if (op.kind === 'archive' && current !== null && current.archived_at !== null) {
        this.audit.skip();
        return { ...toShift(current), archived_at: toMmtIso(current.archived_at), warnings: [] };
      }
      const converting = convertible(day, current?.id ?? null);
      if (converting.some((row) => !caller.grants.covers(code, row.branch_id))) {
        throw forbidden(code);
      }

      // 8. Checks on the result.
      const result = this.resultOf(op, current, date);
      if (op.kind !== 'archive') {
        const assigned = await this.assignments.assignmentsOf(tx, employeeId, {
          from: date,
          to: date,
        });
        if (!assignedOn(assigned, result.branch_id, date)) {
          throw new ProblemException(ErrorCode.NOT_ASSIGNED_TO_BRANCH, 422);
        }
        const failure = crossBranchGap(
          result,
          day.filter((row) => row.archived_at === null),
          gap,
        );
        if (failure !== null) {
          throw new ProblemException(ErrorCode.CROSS_BRANCH_GAP, 422, {
            context: { ...failure },
          });
        }
      }

      // 9. Write.
      const before = current === null ? null : shiftAudit(current);
      if (op.kind === 'update' && current !== null && !this.changes(current, result, converting)) {
        this.audit.skip();
        return { ...toShift(current), warnings: [] };
      }
      if (op.kind === 'create') {
        await this.rows.insertManual(
          tx,
          { ...result, employee_id: employeeId, shift_date: date },
          now,
        );
      } else if (op.kind === 'update') {
        await this.rows.updateManual(tx, result.id, result, now);
      } else {
        await this.rows.archiveAsMarker(tx, result.id, now);
      }
      await this.manual.convert(tx, converting, now);

      // 10 – 11. Attendance seam and the booking warning.
      if (date <= today) {
        await this.detector.redetect(tx, {
          employee_id: employeeId,
          dates: [date],
          actor_user_id: RequestContext.current()?.user_id ?? null,
        });
      }
      const warning = await this.outsideShift.check(tx, employeeId, [date]);

      // 12. Audit, events, website.
      const written = await this.rows.find(tx, result.id);
      if (written === null) throw new Error(`shift ${result.id} vanished inside its own write`);
      await this.audit.emit({
        action: SHIFT_ACTION[op.kind],
        entity_type: 'schedule_shifts',
        entity_id: written.id,
        branch_id: written.branch_id,
        before,
        after: shiftAudit(written),
        reason: op.kind === 'archive' ? (op.body.note ?? null) : null,
      });
      const touched: ChangedShift[] = [
        { branch_id: written.branch_id, shift_date: date },
        ...(current !== null && current.branch_id !== written.branch_id
          ? [{ branch_id: current.branch_id, shift_date: date }]
          : []),
        ...converting.map((row) => ({ branch_id: row.branch_id, shift_date: date })),
      ];
      await this.events.collect(tx, employeeId, touched);
      if (date === today) await this.site.touch(tx, ['barbers']);

      return {
        ...toShift(written),
        ...(written.archived_at === null ? {} : { archived_at: toMmtIso(written.archived_at) }),
        warnings: warning === null ? [] : [warning],
      };
    });
  }

  /** The shift as it will be: id, branch and instants (Myanmar Time on `date`). */
  private resultOf(
    op: Operation,
    current: DayShift | null,
    date: string,
  ): { id: string; branch_id: string; starts_at: Date; ends_at: Date } {
    if (op.kind === 'create') {
      return {
        id: uuidV7(this.clock.now().getTime()),
        branch_id: op.body.branch_id,
        starts_at: new Date(mmtInstant(date, op.body.start_time)),
        ends_at: new Date(mmtInstant(date, op.body.end_time)),
      };
    }
    if (current === null) throw notFound();
    if (op.kind === 'archive') {
      return {
        id: current.id,
        branch_id: current.branch_id,
        starts_at: current.starts_at,
        ends_at: current.ends_at,
      };
    }
    const times = timesOf(current, op.body);
    return {
      id: current.id,
      branch_id: op.body.branch_id ?? current.branch_id,
      starts_at: new Date(mmtInstant(date, times.start_time)),
      ends_at: new Date(mmtInstant(date, times.end_time)),
    };
  }

  /** An edit that sets what is already there, on a manual day with nothing to convert, writes nothing. */
  private changes(
    current: DayShift,
    result: { branch_id: string; starts_at: Date; ends_at: Date },
    converting: readonly DayShift[],
  ): boolean {
    return (
      current.branch_id !== result.branch_id ||
      current.starts_at.getTime() !== result.starts_at.getTime() ||
      current.ends_at.getTime() !== result.ends_at.getTime() ||
      current.source !== SHIFT_SOURCE.MANUAL ||
      converting.length > 0
    );
  }
}

const SHIFT_ACTION = {
  create: SHIFT_CREATE,
  update: SHIFT_UPDATE,
  archive: SHIFT_ARCHIVE,
} as const;
