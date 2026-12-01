import { type Shift, toMmtIso, toMmtIsoMillis } from '@point/shared';

import type { DayShift } from '../repositories/shift-writes.repository.js';
import { SHIFT_SOURCE } from '../repositories/shifts.repository.js';

/** A stored shift as the OpenAPI `Shift` (instants in Myanmar Time, `updated_at` to the millisecond). */
export function toShift(row: DayShift): Shift {
  return {
    id: row.id,
    employee_id: row.employee_id,
    branch_id: row.branch_id,
    shift_date: row.shift_date,
    starts_at: toMmtIso(row.starts_at),
    ends_at: toMmtIso(row.ends_at),
    source: row.source === SHIFT_SOURCE.MANUAL ? 2 : 1,
    schedule_pattern_id: row.schedule_pattern_id,
    updated_at: toMmtIsoMillis(row.updated_at),
  };
}

/** The members an audit row keeps of a shift: where, when and how it was made. */
export function shiftAudit(row: DayShift): Record<string, unknown> {
  return {
    branch_id: row.branch_id,
    shift_date: row.shift_date,
    starts_at: toMmtIso(row.starts_at),
    ends_at: toMmtIso(row.ends_at),
    source: row.source === SHIFT_SOURCE.MANUAL ? 2 : 1,
    archived: row.archived_at !== null,
  };
}
