'use client';

import { useCan } from '../session/grants';

// add-attendance-clock — who reaches *Team › Attendance › Branch QR* (AD-PERM-02 · API-PERM-07 · design
// D10): `attendance_qr.view⁺` is any of the three branch-level codes; each action is asked per branch. The
// screens never show a control the API refuses; the API checks every request.

export interface AttendanceQrAccess {
  /** Any `attendance_qr.*` code at any branch (view⁺): the *Branch QR* entry. */
  readonly any: boolean;
  /** `attendance_qr.view⁺` over the branch: the branch is offered in the selector. */
  readonly viewsAt: (branchId: string) => boolean;
  /** `attendance_qr.create` over the branch: *Regenerate* and *Issue code*. */
  readonly createsAt: (branchId: string) => boolean;
  /** `attendance_qr.delete` over the branch: *Revoke*. */
  readonly deletesAt: (branchId: string) => boolean;
}

export function useAttendanceQrAccess(): AttendanceQrAccess {
  const can = useCan();
  return {
    any: can('attendance_qr.view') || can('attendance_qr.create') || can('attendance_qr.delete'),
    viewsAt: (branchId) =>
      can('attendance_qr.view', { branchId }) ||
      can('attendance_qr.create', { branchId }) ||
      can('attendance_qr.delete', { branchId }),
    createsAt: (branchId) => can('attendance_qr.create', { branchId }),
    deletesAt: (branchId) => can('attendance_qr.delete', { branchId }),
  };
}
