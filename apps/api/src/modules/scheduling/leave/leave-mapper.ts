import { type Leave, type LeaveAffectedBooking, toMmtIso, toMmtIsoMillis } from '@point/shared';

import type { LeaveDetailRow } from '../repositories/leaves.repository.js';

// The one mapper of the OpenAPI `Leave` (add-leave-requests design D8 · LR6): it names every member, so a new
// column never leaks. `updated_at` keeps its milliseconds — the value a client echoes as `expected_updated_at`;
// every other instant is to the second. `affected_bookings` is added by the calls that return it: create, read one
// and approve (P2-RULE-09 · design D7).

export interface EmployeeNames {
  readonly name_mm: string;
  readonly name_en: string | null;
}

const orNull = (value: Date | null): string | null => (value === null ? null : toMmtIso(value));

export function toLeave(
  row: LeaveDetailRow,
  employee: EmployeeNames,
  affected?: readonly LeaveAffectedBooking[],
): Leave {
  return {
    id: row.id,
    employee_id: row.employee_id,
    employee: { id: row.employee_id, name_mm: employee.name_mm, name_en: employee.name_en },
    leave_type_id: row.leave_type_id,
    leave_type: {
      id: row.leave_type_id,
      name_mm: row.type_name_mm,
      name_en: row.type_name_en,
      is_paid: row.type_is_paid,
    },
    start_date: row.start_date,
    end_date: row.end_date,
    day_portion: row.day_portion,
    status: row.status,
    reason: row.reason,
    requested_by_user_id: row.requested_by_user_id,
    decided_by_user_id: row.decided_by_user_id,
    decided_at: orNull(row.decided_at),
    decision_note: row.decision_note,
    cancelled_by_user_id: row.cancelled_by_user_id,
    cancelled_at: orNull(row.cancelled_at),
    created_at: toMmtIso(row.created_at),
    updated_at: toMmtIsoMillis(row.updated_at),
    ...(affected === undefined ? {} : { affected_bookings: [...affected] }),
  };
}
