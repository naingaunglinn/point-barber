import { Injectable } from '@nestjs/common';
import {
  type AttendanceRecordListItem,
  AttendanceMethod,
  ClockOutSource,
  toMmtIso,
} from '@point/shared';

import { DisplayNames } from '../../people/index.js';
import type { AttendanceRecordListRow } from '../repositories/attendance.repository.js';
import { toCode } from './attendance-record-view.js';

// `AttendanceRecordListItem` (P5.ATR.01 · P5.ATR.07 · P5.ATR.09 — OpenAPI Part 5): a record as a list shows it, the
// distance and never a coordinate (P5-RULE-13 · CG-SEC-07). The rows it takes carry no coordinate member at all —
// no list query selects one (add-attendance-records design D8) — and the response schema has none.

const MINUTE_MS = 60_000;

@Injectable()
export class AttendanceListView {
  constructor(private readonly names: DisplayNames) {}

  /** The records in the order given. */
  async many(rows: readonly AttendanceRecordListRow[]): Promise<AttendanceRecordListItem[]> {
    if (rows.length === 0) return [];
    const people = await this.names.ofEmployees(
      rows.map((row) => row.employee_id),
      await this.names.callerLocale(),
    );
    return rows.map((row) => ({
      id: row.id,
      employee: { id: row.employee_id, display_name: people.get(row.employee_id) ?? '' },
      branch_id: row.branch_id,
      business_date: row.business_date,
      clock_in_at: toMmtIso(row.clock_in_at),
      clock_out_at: row.clock_out_at === null ? null : toMmtIso(row.clock_out_at),
      method: toCode(AttendanceMethod, row.method),
      clock_out_source:
        row.clock_out_source === null ? null : toCode(ClockOutSource, row.clock_out_source),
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
      corrected: row.corrected_at !== null,
      voided: row.voided_at !== null,
    }));
  }
}
