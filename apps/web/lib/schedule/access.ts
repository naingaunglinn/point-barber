'use client';

import { useCan } from '../session/grants';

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
}

export function useScheduleAccess(): ScheduleAccess {
  const can = useCan();
  return {
    any: can('schedule.view') || can('schedule.update'),
    viewsAt: (branchId) =>
      can('schedule.view', { branchId }) || can('schedule.update', { branchId }),
    updatesAt: (branchId) => can('schedule.update', { branchId }),
  };
}
