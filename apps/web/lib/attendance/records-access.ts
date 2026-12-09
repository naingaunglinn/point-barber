'use client';

import { ALL_BRANCHES } from '@point/ui';

import { useBranch } from '../session/branch';
import { useCan } from '../session/grants';

// add-attendance-records — who reaches what on *Team › Attendance* (AD-PERM-02 · AD-PERM-03 · API-PERM-07 ·
// design D1 · D10): `attendance.view` / `create` / `update` are branch-level codes (`attendance.resolve` is the
// exceptions board's, part B2). The screens never show a control the API refuses by the same rule the API
// applies; the API checks every request.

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

export interface RecordsAccess {
  readonly any: boolean;
  /** The context's branch, or null for "All branches". */
  readonly branch: string | null;
  /** `attendance.view⁺` of the context. */
  readonly views: boolean;
}

export function useRecordsAccess(): RecordsAccess {
  const can = useCan();
  const { branchId } = useBranch();
  const any = useHasAttendanceCode();
  const branch = branchId === ALL_BRANCHES ? null : branchId;
  const at = (code: (typeof ATTENDANCE_CODES)[number], over: string | null) =>
    over === null ? can(code) : can(code, { branchId: over });
  return {
    any,
    branch,
    views: ATTENDANCE_CODES.some((code) => at(code, branch)),
  };
}
