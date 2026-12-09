import { Injectable } from '@nestjs/common';
import {
  type AttendanceRecord,
  AttendanceExceptionStatus,
  AttendanceExceptionType,
  AttendanceMethod,
  ClockOutSource,
  ManualReason,
  toMmtIso,
  toMmtIsoMillis,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { DisplayNames } from '../../people/index.js';
import { AttendanceExceptionsRepository } from '../repositories/attendance-exceptions.repository.js';
import {
  type AttendanceRecordRow,
  AttendanceRepository,
} from '../repositories/attendance.repository.js';

// `AttendanceRecord` as P5.ATT.02 – 04 answer it (OpenAPI Part 5 · P5-RULE-13): the stored row with its
// shift, its exceptions and the names, and `worked_minutes` = ⌊(clock_out − clock_in) / 1 min⌋ computed
// here, never stored (design D5). The coordinates go to the caller only because the caller is the
// employee: this presenter is the own-clock one (the managers' detail is #48's).

/** A `warnings[]` entry: a code and its parameters (Part 1 `Warning`). */
export interface AttendanceWarning {
  readonly code: string;
  readonly params?: Readonly<Record<string, unknown>>;
}

const MINUTE_MS = 60_000;

@Injectable()
export class AttendanceRecordView {
  constructor(
    private readonly records: AttendanceRepository,
    private readonly exceptions: AttendanceExceptionsRepository,
    private readonly names: DisplayNames,
  ) {}

  /** One record with `warnings`. */
  async one(
    db: Tx,
    row: AttendanceRecordRow,
    warnings: readonly AttendanceWarning[] = [],
  ): Promise<AttendanceRecord> {
    const [view] = await this.many(db, [row], warnings);
    if (view === undefined) throw new Error('AttendanceRecordView.one: no view for the row');
    return view;
  }

  /** The records in the order given, the same `warnings` on each (an empty list for a read). */
  async many(
    db: Tx,
    rows: readonly AttendanceRecordRow[],
    warnings: readonly AttendanceWarning[] = [],
  ): Promise<AttendanceRecord[]> {
    const locale = await this.names.callerLocale();
    const userIds = rows.flatMap((row) =>
      [row.entered_by_user_id, row.corrected_by_user_id, row.voided_by_user_id].flatMap((id) =>
        id === null ? [] : [id],
      ),
    );
    const [people, users, shifts, briefs] = await Promise.all([
      this.names.ofEmployees(
        rows.map((row) => row.employee_id),
        locale,
      ),
      this.names.ofUsers(userIds, locale),
      this.records.shiftRefs(
        db,
        rows.flatMap((row) => (row.schedule_shift_id === null ? [] : [row.schedule_shift_id])),
      ),
      this.exceptions.briefsOf(
        db,
        rows.map((row) => row.id),
      ),
    ]);
    const userRef = (id: string | null) =>
      id === null ? null : { user_id: id, display_name: users.get(id) ?? '' };
    return rows.map((row) => {
      const shift = shifts.find((candidate) => candidate.id === row.schedule_shift_id);
      return {
        id: row.id,
        employee: { id: row.employee_id, display_name: people.get(row.employee_id) ?? '' },
        branch_id: row.branch_id,
        business_date: row.business_date,
        clock_in_at: toMmtIso(row.clock_in_at),
        clock_out_at: row.clock_out_at === null ? null : toMmtIso(row.clock_out_at),
        method: toCode(AttendanceMethod, row.method),
        clock_out_source:
          row.clock_out_source === null ? null : toCode(ClockOutSource, row.clock_out_source),
        shift:
          shift === undefined
            ? null
            : {
                id: shift.id,
                starts_at: toMmtIso(shift.starts_at),
                ends_at: toMmtIso(shift.ends_at),
              },
        late_minutes: row.late_minutes,
        early_leave_minutes: row.early_leave_minutes,
        worked_minutes:
          row.clock_out_at === null
            ? null
            : Math.max(
                0,
                Math.floor((row.clock_out_at.getTime() - row.clock_in_at.getTime()) / MINUTE_MS),
              ),
        clock_in_distance_meters: row.clock_in_distance_meters,
        clock_out_distance_meters: row.clock_out_distance_meters,
        clock_in_latitude: row.clock_in_latitude,
        clock_in_longitude: row.clock_in_longitude,
        clock_out_latitude: row.clock_out_latitude,
        clock_out_longitude: row.clock_out_longitude,
        device_label: row.clock_in_device_label,
        manual_reason: row.manual_reason === null ? null : toCode(ManualReason, row.manual_reason),
        manual_note: row.manual_note,
        entered_by: userRef(row.entered_by_user_id),
        corrected_at: row.corrected_at === null ? null : toMmtIso(row.corrected_at),
        corrected_by: userRef(row.corrected_by_user_id),
        correction_reason: row.correction_reason,
        voided_at: row.voided_at === null ? null : toMmtIso(row.voided_at),
        voided_by: userRef(row.voided_by_user_id),
        void_reason: row.void_reason,
        exceptions: briefs
          .filter((brief) => brief.attendance_record_id === row.id)
          .map((brief) => ({
            id: brief.id,
            exception_type: toCode(AttendanceExceptionType, brief.exception_type),
            status: toCode(AttendanceExceptionStatus, brief.status),
            minutes: brief.minutes,
          })),
        warnings: warnings.map((warning) => ({ ...warning })),
        created_at: toMmtIso(row.created_at),
        // Echoed by the client as `expected_updated_at`, which the write compares to the millisecond (API-IDEM-04).
        updated_at: toMmtIsoMillis(row.updated_at),
      };
    });
  }
}

/** A stored smallint as the wire member of a named set (`codeOf` in the schema). */
export function toCode<T extends Record<string, number>>(set: T, value: number): T[keyof T] {
  const found = Object.values(set).find((code): code is T[keyof T] => code === value);
  if (found === undefined) throw new Error(`unknown code ${value}`);
  return found;
}
