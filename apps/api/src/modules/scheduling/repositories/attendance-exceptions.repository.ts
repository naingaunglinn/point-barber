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

  /** The branch of an exception, for the access guard's loader; null for an id that is no exception. */
  async branchOf(db: Tx, id: string): Promise<string | null> {
    const row = await db.attendance_exceptions.findUnique({
      where: { id },
      select: { branch_id: true },
    });
    return row?.branch_id ?? null;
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
