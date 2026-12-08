import { Injectable } from '@nestjs/common';
import {
  AttendanceExceptionStatus,
  AttendanceExceptionType,
  ErrorCode,
  businessDateOf,
} from '@point/shared';

import type { ReadScope } from '../../../common/access/read-scope.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { SCHEDULE_CHANGED_REASON } from '../attendance/resolution-reasons.js';

// `attendance_exceptions` (DB Part 5 — the scheduling module owns it, design D1 / D7): the one insert,
// and the reads the clock needs. The partial uniques `attendance_exceptions_one_per_shift` and
// `attendance_exceptions_one_incomplete` back the "one per shift and type" rule.

export interface NewAttendanceException {
  readonly id: string;
  readonly employee_id: string;
  readonly branch_id: string;
  readonly business_date: string;
  readonly exception_type: number;
  readonly schedule_shift_id: string | null;
  readonly attendance_record_id: string | null;
  readonly minutes: number | null;
  readonly detected_at: Date;
}

export interface AttendanceExceptionRow {
  readonly id: string;
  readonly employee_id: string;
  readonly branch_id: string;
  readonly business_date: string;
  readonly exception_type: number;
  readonly schedule_shift_id: string | null;
  readonly attendance_record_id: string | null;
  readonly minutes: number | null;
  readonly status: number;
}

/** The filter of P5.EXC.01. */
export interface ExceptionPageFilter {
  readonly scope: ReadScope;
  readonly branch_id?: string;
  readonly employee_id?: string;
  readonly from: string;
  /** Absent = no upper bound (the read answers dates up to now only). */
  readonly to?: string;
  readonly types?: readonly number[];
  readonly statuses: readonly number[];
  /** The id of the last exception of the previous page (the cursor). */
  readonly after?: string;
  /** The page size plus one. */
  readonly take: number;
}

const OWN_SELECT = {
  id: true,
  employee_id: true,
  branch_id: true,
  business_date: true,
  exception_type: true,
  minutes: true,
  schedule_shift_id: true,
  attendance_record_id: true,
  detected_at: true,
  status: true,
  leave_id: true,
  resolution_reason: true,
  resolved_by_user_id: true,
  resolved_at: true,
  updated_at: true,
} as const;

const SELECT = {
  id: true,
  employee_id: true,
  branch_id: true,
  business_date: true,
  exception_type: true,
  schedule_shift_id: true,
  attendance_record_id: true,
  minutes: true,
  status: true,
} as const;

@Injectable()
export class AttendanceExceptionsRepository {
  async insert(tx: Tx, input: NewAttendanceException): Promise<AttendanceExceptionRow> {
    const row = await tx.attendance_exceptions.create({
      data: {
        id: input.id,
        employee_id: input.employee_id,
        branch_id: input.branch_id,
        business_date: new Date(`${input.business_date}T00:00:00Z`),
        exception_type: input.exception_type,
        schedule_shift_id: input.schedule_shift_id,
        attendance_record_id: input.attendance_record_id,
        minutes: input.minutes,
        detected_at: input.detected_at,
        status: AttendanceExceptionStatus.OPEN,
      },
      select: SELECT,
    });
    return { ...row, business_date: businessDateOf(row.business_date) };
  }

  /** True when the record has an INCOMPLETE exception that is not void (`attendance_exceptions_one_incomplete`). */
  async hasLiveIncomplete(db: Tx, recordId: string): Promise<boolean> {
    return (
      (await db.attendance_exceptions.count({
        where: {
          attendance_record_id: recordId,
          exception_type: AttendanceExceptionType.INCOMPLETE,
          status: { not: AttendanceExceptionStatus.VOID },
        },
      })) > 0
    );
  }

  /** The employee's exceptions dated `from` … `to`, newest first; `take` is the cap plus one. */
  async ownIn(
    db: Tx,
    key: { employee_id: string; from: string; to: string; take: number },
  ): Promise<OwnExceptionRow[]> {
    const rows = await db.attendance_exceptions.findMany({
      where: {
        employee_id: key.employee_id,
        business_date: {
          gte: new Date(`${key.from}T00:00:00Z`),
          lte: new Date(`${key.to}T00:00:00Z`),
        },
      },
      orderBy: [{ detected_at: 'desc' }, { id: 'desc' }],
      take: key.take,
      select: OWN_SELECT,
    });
    return rows.map((row) => ({ ...row, business_date: businessDateOf(row.business_date) }));
  }

  /**
   * P5.EXC.01 — exceptions of the scope with a status in `statuses`, by `business_date` desc, `detected_at`
   * desc, then id, `take` rows after the cursor row.
   */
  async page(db: Tx, filter: ExceptionPageFilter): Promise<OwnExceptionRow[]> {
    const where: Record<string, unknown> = {
      business_date: {
        gte: new Date(`${filter.from}T00:00:00Z`),
        ...(filter.to === undefined ? {} : { lte: new Date(`${filter.to}T00:00:00Z`) }),
      },
      status: { in: [...filter.statuses] },
      ...(filter.scope === 'all' ? {} : { branch_id: { in: [...filter.scope] } }),
      ...(filter.branch_id === undefined ? {} : { branch_id: filter.branch_id }),
      ...(filter.employee_id === undefined ? {} : { employee_id: filter.employee_id }),
      ...(filter.types === undefined ? {} : { exception_type: { in: [...filter.types] } }),
    };
    const cursor =
      filter.after === undefined
        ? null
        : await db.attendance_exceptions.findUnique({
            where: { id: filter.after },
            select: { id: true, business_date: true, detected_at: true },
          });
    if (filter.after !== undefined && cursor === null) {
      throw new ProblemException(ErrorCode.VALIDATION, 400, {
        errors: [{ field: 'cursor', code: 'invalid_type' }],
      });
    }
    const rows = await db.attendance_exceptions.findMany({
      where: {
        AND: [
          where,
          cursor === null
            ? {}
            : {
                OR: [
                  { business_date: { lt: cursor.business_date } },
                  { business_date: cursor.business_date, detected_at: { lt: cursor.detected_at } },
                  {
                    business_date: cursor.business_date,
                    detected_at: cursor.detected_at,
                    id: { gt: cursor.id },
                  },
                ],
              },
        ],
      },
      orderBy: [{ business_date: 'desc' }, { detected_at: 'desc' }, { id: 'asc' }],
      take: filter.take,
      select: OWN_SELECT,
    });
    return rows.map((row) => ({ ...row, business_date: businessDateOf(row.business_date) }));
  }

  /**
   * The OPEN exceptions at the branches (add-dashboards design D2 — the exceptions card and the approval count),
   * leaving out the exceptions of `exceptEmployeeId` when given (never one's own — owner C11).
   */
  countOpen(db: Tx, branchIds: readonly string[], exceptEmployeeId?: string): Promise<number> {
    return db.attendance_exceptions.count({
      where: {
        status: AttendanceExceptionStatus.OPEN,
        branch_id: { in: [...branchIds] },
        ...(exceptEmployeeId === undefined ? {} : { employee_id: { not: exceptEmployeeId } }),
      },
    });
  }

  /** The branch of an exception, for the access guard's loader; null for an id that is no exception. */
  async branchOf(db: Tx, id: string): Promise<string | null> {
    const row = await db.attendance_exceptions.findUnique({
      where: { id },
      select: { branch_id: true },
    });
    return row?.branch_id ?? null;
  }

  /** The employee's non-void exceptions dated `date` (re-detection — design D5), at most the cap. */
  async liveOn(db: Tx, employeeId: string, date: string): Promise<LiveExceptionRow[]> {
    return db.attendance_exceptions.findMany({
      where: {
        employee_id: employeeId,
        business_date: new Date(`${date}T00:00:00Z`),
        status: { not: AttendanceExceptionStatus.VOID },
      },
      orderBy: [{ detected_at: 'asc' }, { id: 'asc' }],
      take: LIVE_ON_DATE_CAP,
      select: {
        id: true,
        branch_id: true,
        exception_type: true,
        schedule_shift_id: true,
        attendance_record_id: true,
        minutes: true,
        status: true,
        leave_id: true,
      },
    });
  }

  /**
   * The shifts of `date` whose ABSENT a person VOIDed (owner AR11 = A): a VOID ABSENT whose reason is not the system's
   * own "schedule changed" text. The job never writes a new ABSENT for them.
   */
  async personVoidedAbsentShifts(db: Tx, employeeId: string, date: string): Promise<Set<string>> {
    const rows = await db.attendance_exceptions.findMany({
      where: {
        employee_id: employeeId,
        business_date: new Date(`${date}T00:00:00Z`),
        exception_type: AttendanceExceptionType.ABSENT,
        status: AttendanceExceptionStatus.VOID,
        schedule_shift_id: { not: null },
        NOT: { resolution_reason: SCHEDULE_CHANGED_REASON },
      },
      orderBy: [{ detected_at: 'asc' }, { id: 'asc' }],
      take: LIVE_ON_DATE_CAP,
      select: { schedule_shift_id: true },
    });
    return new Set(
      rows.flatMap((row) => (row.schedule_shift_id === null ? [] : [row.schedule_shift_id])),
    );
  }

  /** OPEN → VOID with the reason and the actor (`attendance_exceptions_resolution_chk`: a reason, no leave). */
  async voidRow(
    tx: Tx,
    id: string,
    resolution: { readonly actor_user_id: string; readonly reason: string; readonly at: Date },
  ): Promise<void> {
    await tx.attendance_exceptions.update({
      where: { id },
      data: {
        status: AttendanceExceptionStatus.VOID,
        resolved_by_user_id: resolution.actor_user_id,
        resolved_at: resolution.at,
        resolution_reason: resolution.reason,
        leave_id: null,
        updated_at: resolution.at,
      },
    });
  }

  /** OPEN → LEAVE with the covering leave (`attendance_exceptions_resolution_chk`: a leave, no reason needed). */
  async linkLeave(
    tx: Tx,
    id: string,
    resolution: { readonly actor_user_id: string; readonly leave_id: string; readonly at: Date },
  ): Promise<void> {
    await tx.attendance_exceptions.update({
      where: { id },
      data: {
        status: AttendanceExceptionStatus.LEAVE,
        resolved_by_user_id: resolution.actor_user_id,
        resolved_at: resolution.at,
        resolution_reason: null,
        leave_id: resolution.leave_id,
        updated_at: resolution.at,
      },
    });
  }

  /**
   * Every non-void exception of a voided record becomes VOID, whatever its status (AR4 ★ · P5.ATR.06 · design D4):
   * the reason, the voider and the time; a leave link is cleared (`attendance_exceptions_resolution_chk`).
   */
  async voidOfRecord(
    tx: Tx,
    recordId: string,
    resolution: { readonly actor_user_id: string; readonly reason: string; readonly at: Date },
  ): Promise<void> {
    await tx.attendance_exceptions.updateMany({
      where: {
        attendance_record_id: recordId,
        status: { not: AttendanceExceptionStatus.VOID },
      },
      data: {
        status: AttendanceExceptionStatus.VOID,
        resolved_by_user_id: resolution.actor_user_id,
        resolved_at: resolution.at,
        resolution_reason: resolution.reason,
        leave_id: null,
        updated_at: resolution.at,
      },
    });
  }

  /** Back to OPEN: the resolution columns are cleared (a LEAVE whose leave was rejected or cancelled — D5). */
  async reopen(tx: Tx, id: string, at: Date): Promise<void> {
    await tx.attendance_exceptions.update({
      where: { id },
      data: {
        status: AttendanceExceptionStatus.OPEN,
        resolved_by_user_id: null,
        resolved_at: null,
        resolution_reason: null,
        leave_id: null,
        updated_at: at,
      },
    });
  }

  /** Refreshes the minutes of an OPEN LATE / EARLY_LEAVE. */
  async setMinutes(tx: Tx, id: string, minutes: number, at: Date): Promise<void> {
    await tx.attendance_exceptions.update({ where: { id }, data: { minutes, updated_at: at } });
  }

  /** Marks a resolved exception "changed after resolution" (AR5): only `updated_at` moves. */
  async touch(tx: Tx, id: string, at: Date): Promise<void> {
    await tx.attendance_exceptions.update({ where: { id }, data: { updated_at: at } });
  }

  /** One exception with everything P5.EXC.01 answers, or null (the resolution reads it again after the lock). */
  async byId(db: Tx, id: string): Promise<OwnExceptionRow | null> {
    const row = await db.attendance_exceptions.findUnique({ where: { id }, select: OWN_SELECT });
    return row === null ? null : { ...row, business_date: businessDateOf(row.business_date) };
  }

  /** Locks the exception row `FOR UPDATE` (lock order: payroll lock → attendance key → rows) and reads it. */
  async lockById(tx: Tx, id: string): Promise<OwnExceptionRow | null> {
    await tx.$queryRaw`SELECT id FROM attendance_exceptions WHERE id = ${id}::uuid FOR UPDATE`;
    return this.byId(tx, id);
  }

  /**
   * True when another non-void exception of the same shift and type (or of the same record, for INCOMPLETE)
   * exists — what `attendance_exceptions_one_per_shift` / `_one_incomplete` would refuse (AR6 ★).
   */
  async hasLiveTwin(
    db: Tx,
    row: Pick<
      OwnExceptionRow,
      'id' | 'exception_type' | 'schedule_shift_id' | 'attendance_record_id'
    >,
  ): Promise<boolean> {
    const incomplete = row.exception_type === AttendanceExceptionType.INCOMPLETE;
    const key = incomplete ? row.attendance_record_id : row.schedule_shift_id;
    if (key === null) return false;
    return (
      (await db.attendance_exceptions.count({
        where: {
          id: { not: row.id },
          exception_type: row.exception_type,
          status: { not: AttendanceExceptionStatus.VOID },
          ...(incomplete ? { attendance_record_id: key } : { schedule_shift_id: key }),
        },
      })) > 0
    );
  }

  /**
   * Sets or clears the resolution (`attendance_exceptions_resolution_chk`): OPEN clears all four members, EXCUSED /
   * VOID carry a reason, CONFIRMED may, LEAVE carries the leave and no reason.
   */
  async resolve(
    tx: Tx,
    id: string,
    resolution: {
      readonly status: number;
      readonly resolved_by_user_id: string | null;
      readonly resolution_reason: string | null;
      readonly leave_id: string | null;
      readonly at: Date;
    },
  ): Promise<void> {
    const open = resolution.status === AttendanceExceptionStatus.OPEN;
    await tx.attendance_exceptions.update({
      where: { id },
      data: {
        status: resolution.status,
        resolved_by_user_id: open ? null : resolution.resolved_by_user_id,
        resolved_at: open ? null : resolution.at,
        resolution_reason: resolution.resolution_reason,
        leave_id: resolution.leave_id,
        updated_at: resolution.at,
      },
    });
  }

  /** The exceptions of the records, by detection time (bounded: at most four types per record). */
  async briefsOf(db: Tx, recordIds: readonly string[]): Promise<ExceptionBriefRow[]> {
    if (recordIds.length === 0) return [];
    return db.attendance_exceptions.findMany({
      where: { attendance_record_id: { in: [...recordIds] } },
      orderBy: [{ detected_at: 'asc' }, { id: 'asc' }],
      take: recordIds.length * BRIEFS_PER_RECORD,
      select: {
        id: true,
        attendance_record_id: true,
        exception_type: true,
        status: true,
        minutes: true,
      },
    });
  }
}

/** What re-detection reads of the exceptions of one employee and date (design D5). */
export interface LiveExceptionRow {
  readonly id: string;
  readonly branch_id: string;
  readonly exception_type: number;
  readonly schedule_shift_id: string | null;
  readonly attendance_record_id: string | null;
  readonly minutes: number | null;
  readonly status: number;
  readonly leave_id: string | null;
}

/** The most exceptions one employee can have on one date: four types over a few shifts and records. */
const LIVE_ON_DATE_CAP = 100;

/** A record carries at most one exception per type (the partial uniques), and there are four types. */
const BRIEFS_PER_RECORD = 4;

/** An exception with everything P5.ATT.04 answers (`AttendanceException`). */
export interface OwnExceptionRow {
  readonly id: string;
  readonly employee_id: string;
  readonly branch_id: string;
  readonly business_date: string;
  readonly exception_type: number;
  readonly minutes: number | null;
  readonly schedule_shift_id: string | null;
  readonly attendance_record_id: string | null;
  readonly detected_at: Date;
  readonly status: number;
  readonly leave_id: string | null;
  readonly resolution_reason: string | null;
  readonly resolved_by_user_id: string | null;
  readonly resolved_at: Date | null;
  readonly updated_at: Date;
}

export interface ExceptionBriefRow {
  readonly id: string;
  readonly attendance_record_id: string | null;
  readonly exception_type: number;
  readonly status: number;
  readonly minutes: number | null;
}
