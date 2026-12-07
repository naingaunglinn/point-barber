'use client';

import { useCan } from '../session/grants';

/** The grants' `can` of the signed-in area. */
export type ScheduleCan = ReturnType<typeof useCan>;

/** Any `schedule.*` code over the branch: the branch's patterns may be read (AD-PERM-02). */
export function holdsScheduleAt(can: ScheduleCan, branchId: string): boolean {
  return (
    can('schedule.view', { branchId }) ||
    can('schedule.update', { branchId }) ||
    can('schedule.create', { branchId }) ||
    can('schedule.delete', { branchId })
  );
}

// add-schedule-patterns — who reaches what on Team › Schedule (AD-PERM-02 · AD-PERM-03 · API-PERM-07 ·
// design D9): `schedule.view` and `schedule.update` are branch-level codes, so a screen asks about each
// branch. The screens never show a control the API refuses; the API checks every request.

export interface ScheduleAccess {
  /** Any `schedule.*` code at any branch (AD-PERM-03): the *Team › Schedule* entry. */
  readonly any: boolean;
  /** `schedule.view⁺` over the branch: the branch is offered in the selector. */
  readonly viewsAt: (branchId: string) => boolean;
  /** `schedule.update` over the branch: a segment may be saved there (P2.PAT.02 needs every branch). */
  readonly updatesAt: (branchId: string) => boolean;
  /** `schedule.create` over the branch: a single-day shift may be added there (P2.SHF.03). */
  readonly createsAt: (branchId: string) => boolean;
  /** `schedule.delete` over the branch: a single-day shift may be removed there (P2.SHF.05). */
  readonly deletesAt: (branchId: string) => boolean;
}

export function useScheduleAccess(): ScheduleAccess {
  const can = useCan();
  return {
    any:
      can('schedule.view') ||
      can('schedule.update') ||
      can('schedule.create') ||
      can('schedule.delete'),
    viewsAt: (branchId) => holdsScheduleAt(can, branchId),
    updatesAt: (branchId) => can('schedule.update', { branchId }),
    createsAt: (branchId) => can('schedule.create', { branchId }),
    deletesAt: (branchId) => can('schedule.delete', { branchId }),
  };
}
