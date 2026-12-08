import { Injectable } from '@nestjs/common';
import { AttendanceMethod, ClockOutSource, ErrorCode, businessDateOf } from '@point/shared';
import { z } from 'zod';

import type { ReadScope } from '../../../common/access/read-scope.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';

// The attendance records (Part 5 — the scheduling module owns `attendance_records`): the reads of
// `add-payment-collector-picker` and `add-stock-levels-usage`, and the writes of the own clock
// (`add-attendance-clock` design D3 – D5).

/** An open record: someone clocked in at a branch and not yet clocked out (P5-RULE-18). */
export interface OpenAttendanceRecord {
  readonly employee_id: string;
  readonly clock_in_at: Date;
}

/** The open record of one employee: where and since when (`Attendance.openRecordOf`, P5-RULE-18). */
export interface EmployeeOpenRecord {
  readonly id: string;
  readonly employee_id: string;
  readonly branch_id: string;
  /** The Myanmar date of the clock-in, `YYYY-MM-DD`. */
  readonly business_date: string;
  readonly clock_in_at: Date;
}

/** A stored attendance record, coordinates as numbers and the date as `YYYY-MM-DD`. */
export interface AttendanceRecordRow {
  readonly id: string;
  readonly employee_id: string;
  readonly branch_id: string;
  readonly business_date: string;
  readonly clock_in_at: Date;
  readonly clock_out_at: Date | null;
  readonly method: number;
  readonly qr_token_id: string | null;
  readonly clock_in_latitude: number | null;
  readonly clock_in_longitude: number | null;
  readonly clock_in_distance_meters: number | null;
  readonly clock_in_device_label: string | null;
  readonly clock_out_source: number | null;
  readonly clock_out_latitude: number | null;
  readonly clock_out_longitude: number | null;
  readonly clock_out_distance_meters: number | null;
  readonly manual_reason: number | null;
  readonly manual_note: string | null;
  readonly entered_by_user_id: string | null;
  readonly schedule_shift_id: string | null;
  readonly late_minutes: number;
  readonly early_leave_minutes: number;
  readonly corrected_at: Date | null;
  readonly corrected_by_user_id: string | null;
  readonly correction_reason: string | null;
  readonly voided_at: Date | null;
  readonly voided_by_user_id: string | null;
  readonly void_reason: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

/** The four raw-coordinate members of a record: selected only for the employee and `attendance.update` (P5-RULE-13). */
type CoordinateMember =
  'clock_in_latitude' | 'clock_in_longitude' | 'clock_out_latitude' | 'clock_out_longitude';

/** A stored record without its coordinates — what no list reads (CG-SEC-07 · design D8). */
export type AttendanceRecordListRow = Omit<AttendanceRecordRow, CoordinateMember>;

const NO_COORDINATES = {
  clock_in_latitude: true,
  clock_in_longitude: true,
  clock_out_latitude: true,
  clock_out_longitude: true,
} as const;

/** The filter of P5.ATR.01 (P5.ATR.07 reuses `employee_id`, `from` = `to` and the scope). */
export interface RecordPageFilter {
  readonly scope: ReadScope;
  readonly branch_id?: string;
  readonly employee_id?: string;
  readonly from: string;
  readonly to: string;
  readonly method?: number;
  readonly open?: boolean;
  readonly include_voided: boolean;
  /** The id of the last record of the previous page (the cursor). */
  readonly after?: string;
  /** The page size plus one. */
  readonly take: number;
}

const dayOf = (date: string): Date => new Date(`${date}T00:00:00Z`);

/** What a self clock-in stores (D3 step 10); the DB fills the rest. */
export interface NewClockIn {
  readonly id: string;
  readonly employee_id: string;
  readonly branch_id: string;
  readonly business_date: string;
  readonly clock_in_at: Date;
  readonly qr_token_id: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly distance_meters: number;
  readonly device_label: string | null;
  readonly schedule_shift_id: string | null;
  readonly late_minutes: number;
}

/** What closing a record sets (D4 / D5): the time, the source and, for a self clock-out, the position. */
export interface RecordClose {
  readonly clock_out_at: Date;
  readonly clock_out_source: number;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly distance_meters: number | null;
  readonly early_leave_minutes: number;
}

/** What a manager's manual entry stores (P5.ATR.03 · D3): method 2 with its reason, entered by the caller. */
export interface NewManualRecord {
  readonly id: string;
  readonly employee_id: string;
  readonly branch_id: string;
  readonly business_date: string;
  readonly clock_in_at: Date;
  readonly clock_out_at: Date | null;
  readonly manual_reason: number;
  readonly manual_note: string | null;
  readonly entered_by_user_id: string;
  readonly schedule_shift_id: string | null;
  readonly late_minutes: number;
  readonly early_leave_minutes: number;
}

/** The times a write sets on a record, with the matching they came from (design D2). */
export interface RecordTimes {
  readonly business_date: string;
  readonly clock_in_at: Date;
  readonly clock_out_at: Date | null;
  readonly schedule_shift_id: string | null;
  readonly late_minutes: number;
  readonly early_leave_minutes: number;
}

/** Who corrected a record and why — `attendance_records_correction_chk` wants all three or none. */
export interface Correction {
  readonly by_user_id: string;
  readonly reason: string;
  readonly at: Date;
}

const idRows = z.array(z.object({ id: z.uuid() }));

const toRow = (row: {
  readonly business_date: Date;
  readonly clock_in_latitude: { toNumber(): number } | null;
  readonly clock_in_longitude: { toNumber(): number } | null;
  readonly clock_out_latitude: { toNumber(): number } | null;
  readonly clock_out_longitude: { toNumber(): number } | null;
}): Pick<
  AttendanceRecordRow,
  | 'business_date'
  | 'clock_in_latitude'
  | 'clock_in_longitude'
  | 'clock_out_latitude'
  | 'clock_out_longitude'
> => ({
  business_date: businessDateOf(row.business_date),
  clock_in_latitude: row.clock_in_latitude?.toNumber() ?? null,
  clock_in_longitude: row.clock_in_longitude?.toNumber() ?? null,
  clock_out_latitude: row.clock_out_latitude?.toNumber() ?? null,
  clock_out_longitude: row.clock_out_longitude?.toNumber() ?? null,
});

/** "At most 100" open records of a branch (add-attendance-clock design D1 — the same read). */
const OPEN_RECORDS_LIMIT = 100;

/** One employee's records on one date never come near this (the DB forbids overlaps); the cap keeps the read bounded. */
const RECORDS_PER_DATE_CAP = 100;

@Injectable()
export class AttendanceRepository {
  /** Not voided, not clocked out, of the Myanmar date `date`, earliest clock-in first (ties by id). */
  openAt(db: Tx, key: { branch_id: string; date: string }): Promise<OpenAttendanceRecord[]> {
    return db.attendance_records.findMany({
      where: {
        branch_id: key.branch_id,
        business_date: new Date(`${key.date}T00:00:00Z`),
        clock_out_at: null,
        voided_at: null,
      },
      orderBy: [{ clock_in_at: 'asc' }, { id: 'asc' }],
      select: { employee_id: true, clock_in_at: true },
      take: OPEN_RECORDS_LIMIT,
    });
  }

  /**
   * The employee's open record — `clock_out_at` null, not voided (the partial unique index
   * `attendance_records_one_open` allows one) — or null.
   */
  async openOf(db: Tx, employeeId: string): Promise<EmployeeOpenRecord | null> {
    const row = await db.attendance_records.findFirst({
      where: { employee_id: employeeId, clock_out_at: null, voided_at: null },
      orderBy: [{ clock_in_at: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        employee_id: true,
        branch_id: true,
        business_date: true,
        clock_in_at: true,
      },
    });
    return row === null ? null : { ...row, business_date: businessDateOf(row.business_date) };
  }

  /**
   * `pg_advisory_xact_lock(hashtextextended('attendance:' || employee_id, 0))`, held to commit — every writer
   * of one employee's records takes it first (design D3 step 4 · CG-DB-08 · module-map row `AttendanceLock`).
   */
  async lockEmployee(tx: Tx, employeeId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`attendance:${employeeId}`}, 0))`;
  }

  /** The employee's open record (not clocked out, not voided), locked `FOR UPDATE`, or null (D3 step 5). */
  async openForUpdate(tx: Tx, employeeId: string): Promise<AttendanceRecordRow | null> {
    const rows = idRows.parse(
      await tx.$queryRaw<unknown[]>`
        SELECT id FROM attendance_records
        WHERE employee_id = ${employeeId}::uuid AND clock_out_at IS NULL AND voided_at IS NULL
        FOR UPDATE`,
    );
    const id = rows[0]?.id;
    return id === undefined ? null : this.byId(tx, id);
  }

  async byId(db: Tx, id: string): Promise<AttendanceRecordRow | null> {
    const row = await db.attendance_records.findUnique({ where: { id } });
    return row === null ? null : { ...row, ...toRow(row) };
  }

  /** Inserts a self clock-in (method 1 QR_GPS — `attendance_records_method_fields_chk`). */
  async insertClockIn(tx: Tx, input: NewClockIn): Promise<AttendanceRecordRow> {
    const row = await tx.attendance_records.create({
      data: {
        id: input.id,
        employee_id: input.employee_id,
        branch_id: input.branch_id,
        business_date: new Date(`${input.business_date}T00:00:00Z`),
        clock_in_at: input.clock_in_at,
        method: 1,
        qr_token_id: input.qr_token_id,
        clock_in_latitude: input.latitude,
        clock_in_longitude: input.longitude,
        clock_in_distance_meters: input.distance_meters,
        clock_in_device_label: input.device_label,
        schedule_shift_id: input.schedule_shift_id,
        late_minutes: input.late_minutes,
      },
    });
    return { ...row, ...toRow(row) };
  }

  /** Closes an open record: the time, the source, the position of a self clock-out and the early leave. */
  async close(tx: Tx, id: string, input: RecordClose, now: Date): Promise<AttendanceRecordRow> {
    const row = await tx.attendance_records.update({
      where: { id },
      data: {
        clock_out_at: input.clock_out_at,
        clock_out_source: input.clock_out_source,
        clock_out_latitude: input.latitude,
        clock_out_longitude: input.longitude,
        clock_out_distance_meters: input.distance_meters,
        early_leave_minutes: input.early_leave_minutes,
        updated_at: now,
      },
    });
    return { ...row, ...toRow(row) };
  }

  /** The ids among `shiftIds` that a non-voided record of the employee already matched (design D6). */
  async matchedShiftIds(
    db: Tx,
    employeeId: string,
    shiftIds: readonly string[],
    exceptRecordId?: string,
  ): Promise<Set<string>> {
    if (shiftIds.length === 0) return new Set();
    const rows = await db.attendance_records.findMany({
      where: {
        employee_id: employeeId,
        voided_at: null,
        schedule_shift_id: { in: [...shiftIds] },
        ...(exceptRecordId === undefined ? {} : { id: { not: exceptRecordId } }),
      },
      select: { schedule_shift_id: true },
      take: shiftIds.length,
    });
    return new Set(
      rows.flatMap((row) => (row.schedule_shift_id === null ? [] : [row.schedule_shift_id])),
    );
  }

  /** The label the session stores for the device — copied to the record at clock-in (D-AUTH-05). */
  async sessionDeviceLabel(db: Tx, sessionId: string): Promise<string | null> {
    const row = await db.user_sessions.findUnique({
      where: { id: sessionId },
      select: { device_label: true },
    });
    return row?.device_label ?? null;
  }

  /** The shifts a record points at, by id. */
  async shiftRefs(
    db: Tx,
    ids: readonly string[],
  ): Promise<{ id: string; starts_at: Date; ends_at: Date }[]> {
    if (ids.length === 0) return [];
    return db.schedule_shifts.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, starts_at: true, ends_at: true },
      take: ids.length,
    });
  }

  /** The employee's latest non-voided record, by clock-in — the replay of a clock-out looks at it (D5). */
  async latestOf(db: Tx, employeeId: string): Promise<AttendanceRecordRow | null> {
    const row = await db.attendance_records.findFirst({
      where: { employee_id: employeeId, voided_at: null },
      orderBy: [{ clock_in_at: 'desc' }, { id: 'desc' }],
    });
    return row === null ? null : { ...row, ...toRow(row) };
  }

  /**
   * The employee's records dated `from` … `to`, voided ones included, newest clock-in first (P5.ATT.04).
   * `take` is the cap plus one, so the caller can tell the cap was hit.
   */
  async ownIn(
    db: Tx,
    key: { employee_id: string; from: string; to: string; take: number },
  ): Promise<AttendanceRecordRow[]> {
    const rows = await db.attendance_records.findMany({
      where: {
        employee_id: key.employee_id,
        business_date: {
          gte: new Date(`${key.from}T00:00:00Z`),
          lte: new Date(`${key.to}T00:00:00Z`),
        },
      },
      orderBy: [{ clock_in_at: 'desc' }, { id: 'desc' }],
      take: key.take,
    });
    return rows.map((row) => ({ ...row, ...toRow(row) }));
  }

  /**
   * P5.ATR.01 — records of the scope dated `from` … `to`, by `business_date` desc, `clock_in_at` desc, then id,
   * `take` rows after the cursor row. No coordinate column is selected (design D8).
   */
  async page(db: Tx, filter: RecordPageFilter): Promise<AttendanceRecordListRow[]> {
    const where: Record<string, unknown> = {
      business_date: { gte: dayOf(filter.from), lte: dayOf(filter.to) },
      ...(filter.scope === 'all' ? {} : { branch_id: { in: [...filter.scope] } }),
      ...(filter.branch_id === undefined ? {} : { branch_id: filter.branch_id }),
      ...(filter.employee_id === undefined ? {} : { employee_id: filter.employee_id }),
      ...(filter.method === undefined ? {} : { method: filter.method }),
      ...(filter.open === true ? { clock_out_at: null } : {}),
      ...(filter.open === false ? { clock_out_at: { not: null } } : {}),
      ...(filter.include_voided ? {} : { voided_at: null }),
    };
    const cursor = filter.after === undefined ? null : await this.cursorRow(db, filter.after);
    const rows = await db.attendance_records.findMany({
      where: {
        AND: [
          where,
          cursor === null
            ? {}
            : {
                OR: [
                  { business_date: { lt: cursor.business_date } },
                  { business_date: cursor.business_date, clock_in_at: { lt: cursor.clock_in_at } },
                  {
                    business_date: cursor.business_date,
                    clock_in_at: cursor.clock_in_at,
                    id: { gt: cursor.id },
                  },
                ],
              },
        ],
      },
      orderBy: [{ business_date: 'desc' }, { clock_in_at: 'desc' }, { id: 'asc' }],
      omit: NO_COORDINATES,
      take: filter.take,
    });
    return rows.map((row) => ({ ...row, business_date: businessDateOf(row.business_date) }));
  }

  /** The sort keys of the cursor's row; a cursor that names no record is 400 `validation` on `cursor`. */
  private async cursorRow(
    db: Tx,
    id: string,
  ): Promise<{ id: string; business_date: Date; clock_in_at: Date }> {
    const row = await db.attendance_records.findUnique({
      where: { id },
      select: { id: true, business_date: true, clock_in_at: true },
    });
    if (row === null) {
      throw new ProblemException(ErrorCode.VALIDATION, 400, {
        errors: [{ field: 'cursor', code: 'invalid_type' }],
      });
    }
    return row;
  }

  /** One record for P5.ATR.02: the coordinates are selected only when `withCoordinates` (P5-RULE-13 · D8). */
  async detail(db: Tx, id: string, withCoordinates: boolean): Promise<AttendanceRecordRow | null> {
    const row = await db.attendance_records.findUnique({
      where: { id },
      ...(withCoordinates ? {} : { omit: NO_COORDINATES }),
    });
    if (row === null) return null;
    return {
      ...row,
      business_date: businessDateOf(row.business_date),
      clock_in_latitude:
        'clock_in_latitude' in row ? (row.clock_in_latitude?.toNumber() ?? null) : null,
      clock_in_longitude:
        'clock_in_longitude' in row ? (row.clock_in_longitude?.toNumber() ?? null) : null,
      clock_out_latitude:
        'clock_out_latitude' in row ? (row.clock_out_latitude?.toNumber() ?? null) : null,
      clock_out_longitude:
        'clock_out_longitude' in row ? (row.clock_out_longitude?.toNumber() ?? null) : null,
    };
  }

  /** The employee's non-voided records of the Myanmar date `date`, no coordinates (re-detection reads times only). */
  async nonVoidedOn(db: Tx, employeeId: string, date: string): Promise<AttendanceRecordListRow[]> {
    const rows = await db.attendance_records.findMany({
      where: { employee_id: employeeId, business_date: dayOf(date), voided_at: null },
      orderBy: [{ clock_in_at: 'asc' }, { id: 'asc' }],
      omit: NO_COORDINATES,
      take: RECORDS_PER_DATE_CAP,
    });
    return rows.map((row) => ({ ...row, business_date: businessDateOf(row.business_date) }));
  }

  /** The employees with a non-voided record that is still open (the automatic clock-out looks at them — design D6). */
  async employeesWithOpenRecord(db: Tx): Promise<string[]> {
    const rows = await db.attendance_records.findMany({
      where: { clock_out_at: null, voided_at: null },
      distinct: ['employee_id'],
      orderBy: { employee_id: 'asc' },
      take: READ_ROW_CEILING + 1,
      select: { employee_id: true },
    });
    return assertWithinCeiling(rows, 'AttendanceRepository.employeesWithOpenRecord').map(
      (row) => row.employee_id,
    );
  }

  /** The employees with a non-voided record of `date` that is open or was closed by the automatic rule (the 23:55 run). */
  async employeesWithUnfinishedOn(db: Tx, date: string): Promise<string[]> {
    const rows = await db.attendance_records.findMany({
      where: {
        business_date: dayOf(date),
        voided_at: null,
        OR: [{ clock_out_at: null }, { clock_out_source: ClockOutSource.AUTO_SHIFT_END }],
      },
      distinct: ['employee_id'],
      orderBy: { employee_id: 'asc' },
      take: READ_ROW_CEILING + 1,
      select: { employee_id: true },
    });
    return assertWithinCeiling(rows, 'AttendanceRepository.employeesWithUnfinishedOn').map(
      (row) => row.employee_id,
    );
  }

  /** Locks the record `FOR UPDATE` and reads it again — the write's row lock after the attendance key (design D2). */
  async lockById(tx: Tx, id: string): Promise<AttendanceRecordRow | null> {
    await tx.$queryRaw`SELECT id FROM attendance_records WHERE id = ${id}::uuid FOR UPDATE`;
    return this.byId(tx, id);
  }

  /** The id of another open non-voided record of the employee, or null (`attendance_records_one_open`). */
  async otherOpenId(tx: Tx, employeeId: string, exceptId: string | null): Promise<string | null> {
    const rows = idRows.parse(
      await tx.$queryRaw<unknown[]>`
        SELECT id FROM attendance_records
        WHERE employee_id = ${employeeId}::uuid AND clock_out_at IS NULL AND voided_at IS NULL
          AND (${exceptId}::uuid IS NULL OR id <> ${exceptId}::uuid)
        LIMIT 1`,
    );
    return rows[0]?.id ?? null;
  }

  /**
   * True when `[clockIn, clockOut)` (an open end runs on) overlaps another non-voided record of the employee — the
   * range the DB EXCLUDE `attendance_records_no_overlap` uses, so the answer matches what the DB would refuse.
   */
  async overlaps(
    tx: Tx,
    key: {
      employee_id: string;
      clock_in_at: Date;
      clock_out_at: Date | null;
      except_id: string | null;
    },
  ): Promise<boolean> {
    const rows = idRows.parse(
      await tx.$queryRaw<unknown[]>`
        SELECT id FROM attendance_records
        WHERE employee_id = ${key.employee_id}::uuid AND voided_at IS NULL
          AND (${key.except_id}::uuid IS NULL OR id <> ${key.except_id}::uuid)
          AND tstzrange(clock_in_at, COALESCE(clock_out_at, 'infinity'::timestamptz), '[)')
              && tstzrange(${key.clock_in_at}::timestamptz,
                           COALESCE(${key.clock_out_at}::timestamptz, 'infinity'::timestamptz), '[)')
        LIMIT 1`,
    );
    return rows.length > 0;
  }

  /** A manual entry (method 2 — `attendance_records_method_fields_chk`); a sent clock-out is source 2 MANUAL. */
  async insertManual(tx: Tx, input: NewManualRecord): Promise<AttendanceRecordRow> {
    const row = await tx.attendance_records.create({
      data: {
        id: input.id,
        employee_id: input.employee_id,
        branch_id: input.branch_id,
        business_date: dayOf(input.business_date),
        clock_in_at: input.clock_in_at,
        clock_out_at: input.clock_out_at,
        clock_out_source: input.clock_out_at === null ? null : ClockOutSource.MANUAL,
        method: AttendanceMethod.MANUAL,
        manual_reason: input.manual_reason,
        manual_note: input.manual_note,
        entered_by_user_id: input.entered_by_user_id,
        schedule_shift_id: input.schedule_shift_id,
        late_minutes: input.late_minutes,
        early_leave_minutes: input.early_leave_minutes,
      },
    });
    return { ...row, ...toRow(row) };
  }

  /** Closes an open record by hand (P5.ATR.04): source 2 MANUAL with the correction columns and the reason. */
  async closeManual(
    tx: Tx,
    id: string,
    close: { clock_out_at: Date; early_leave_minutes: number } & Correction,
  ): Promise<AttendanceRecordRow> {
    const row = await tx.attendance_records.update({
      where: { id },
      data: {
        clock_out_at: close.clock_out_at,
        clock_out_source: ClockOutSource.MANUAL,
        early_leave_minutes: close.early_leave_minutes,
        corrected_at: close.at,
        corrected_by_user_id: close.by_user_id,
        correction_reason: close.reason,
        updated_at: close.at,
      },
    });
    return { ...row, ...toRow(row) };
  }

  /** A correction of the times (P5.ATR.05): `business_date` follows `clock_in_at`; the source stays as it was. */
  async correct(tx: Tx, id: string, times: RecordTimes & Correction): Promise<AttendanceRecordRow> {
    const row = await tx.attendance_records.update({
      where: { id },
      data: {
        business_date: dayOf(times.business_date),
        clock_in_at: times.clock_in_at,
        clock_out_at: times.clock_out_at,
        schedule_shift_id: times.schedule_shift_id,
        late_minutes: times.late_minutes,
        early_leave_minutes: times.early_leave_minutes,
        corrected_at: times.at,
        corrected_by_user_id: times.by_user_id,
        correction_reason: times.reason,
        updated_at: times.at,
      },
    });
    return { ...row, ...toRow(row) };
  }

  /** Voids a record (P5.ATR.06): the three columns of `attendance_records_void_chk`; the row stays (D-DAT-05). */
  async voidRecord(
    tx: Tx,
    id: string,
    voided: { by_user_id: string; reason: string; at: Date },
  ): Promise<AttendanceRecordRow> {
    const row = await tx.attendance_records.update({
      where: { id },
      data: {
        voided_at: voided.at,
        voided_by_user_id: voided.by_user_id,
        void_reason: voided.reason,
        updated_at: voided.at,
      },
    });
    return { ...row, ...toRow(row) };
  }

  /** The employee and the branch of a record — the access loader and the coordinate rule read them first. */
  keysOf(db: Tx, id: string): Promise<{ employee_id: string; branch_id: string } | null> {
    return db.attendance_records.findUnique({
      where: { id },
      select: { employee_id: true, branch_id: true },
    });
  }

  /** The non-voided records of one employee on one date at the branches of the scope, at most `take`. */
  async ofEmployeeOn(
    db: Tx,
    key: { employee_id: string; date: string; scope: ReadScope; take: number },
  ): Promise<AttendanceRecordListRow[]> {
    return this.page(db, {
      scope: key.scope,
      employee_id: key.employee_id,
      from: key.date,
      to: key.date,
      include_voided: false,
      take: key.take,
    });
  }
}
