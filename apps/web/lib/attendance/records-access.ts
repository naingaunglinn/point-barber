'use client';

import { ALL_BRANCHES } from '@point/ui';
import type {
  AttendanceException,
  AttendanceRecord,
  AttendanceRecordListItem,
} from '@point/shared';

import { useBranch } from '../session/branch';
import { useCan } from '../session/grants';
import { useMe } from '../session/use-me';

// add-attendance-records — who reaches what on *Team › Attendance* (AD-PERM-02 · AD-PERM-03 · API-PERM-07 ·
// design D1 · D10): `attendance.view` / `create` / `update` are branch-level codes (`attendance.resolve` is the
// exceptions board's, part B2). The screens never show a control the API refuses by the same rule the API
// applies (`can()` for the record's branch + the record's state + "not your own"); the API checks every request.

export const ATTENDANCE_CODES = [
  'attendance.view',
  'attendance.create',
  'attendance.update',
  'attendance.resolve',
] as const;

/** Any `attendance.*` code at any branch (AD-NAV-02): the *Team › Attendance* entry of the rail. Needs the grants only. */
export function useHasAttendanceCode(): boolean {
  const can = useCan();
  return ATTENDANCE_CODES.some((code) => can(code));
}

export interface RecordActions {
  /** P5.ATR.04 — `attendance.create` over the record's branch, an open record. */
  readonly clockOut: boolean;
  /** P5.ATR.05 — `attendance.update`, a closed record (a correction never closes an open one — owner AR-S2 = A). */
  readonly correct: boolean;
  /** P5.ATR.06 — `attendance.update`, a record not yet voided. */
  readonly void: boolean;
}

export interface RecordsAccess {
  readonly any: boolean;
  /** The context's branch, or null for "All branches". */
  readonly branch: string | null;
  /** `attendance.view⁺` of the context. */
  readonly views: boolean;
  /** `attendance.create` at the branch: *Add attendance* (null branch: at any branch). */
  readonly creates: boolean;
  readonly createsAt: (branchId: string) => boolean;
  /** The actions of the drawer for one record (D10: own rows without actions). */
  readonly actions: (
    record: Pick<AttendanceRecord, 'branch_id' | 'clock_out_at' | 'employee'> & {
      readonly voided_at?: string | null;
    },
  ) => RecordActions;
  /**
   * P5.EXC.02 — what the caller may do to one exception (D10): `attendance.resolve` over its branch, never on
   * one's own exception (owner C11) and none on a `locked` one.
   */
  readonly mayResolve: (
    exception: Pick<AttendanceException, 'branch_id' | 'employee' | 'locked'>,
  ) => boolean;
  /** The row of a list as `actions` needs it. */
  readonly rowActions: (
    row: Pick<AttendanceRecordListItem, 'branch_id' | 'clock_out_at' | 'employee' | 'voided'>,
  ) => RecordActions;
}

const NONE: RecordActions = { clockOut: false, correct: false, void: false };

export function useRecordsAccess(): RecordsAccess {
  const can = useCan();
  const { branchId } = useBranch();
  const me = useMe().data;
  const any = useHasAttendanceCode();
  const branch = branchId === ALL_BRANCHES ? null : branchId;
  const at = (code: (typeof ATTENDANCE_CODES)[number], over: string | null) =>
    over === null ? can(code) : can(code, { branchId: over });
  const decide = (
    row: { branch_id: string; clock_out_at?: string | null; employee: { id: string } },
    voided: boolean,
  ): RecordActions => {
    if (voided || row.employee.id === me?.employee.id) return NONE;
    const open = row.clock_out_at === null || row.clock_out_at === undefined;
    return {
      clockOut: open && at('attendance.create', row.branch_id),
      correct: !open && at('attendance.update', row.branch_id),
      void: at('attendance.update', row.branch_id),
    };
  };
  return {
    any,
    branch,
    views: ATTENDANCE_CODES.some((code) => at(code, branch)),
    creates: at('attendance.create', branch),
    createsAt: (over) => at('attendance.create', over),
    actions: (record) =>
      decide(record, record.voided_at !== null && record.voided_at !== undefined),
    rowActions: (row) => decide(row, row.voided),
    mayResolve: (exception) =>
      !exception.locked &&
      exception.employee.id !== me?.employee.id &&
      at('attendance.resolve', exception.branch_id),
  };
}
