'use client';

import { ALL_BRANCHES } from '@point/ui';
import { LeaveStatus, type Leave } from '@point/shared';

import { useBranch } from '../session/branch';
import { useCan } from '../session/grants';
import { useMe } from '../session/use-me';

// add-leave-requests — who reaches what on the leave screens (AD-PERM-02 · AD-PERM-03 · API-PERM-07 ·
// design D2 · D3 · D10): `leave.view` … `leave.approve` are branch-level codes. The screens never show a
// control the API refuses by the same rule the API applies (`can()` + status + "not own"); the API checks
// every request. The leave DTO carries no branch, so a branch-level code is asked about the branch in the
// context chip (a holder at branch scope always has one chosen); with "All branches" it is asked company-wide.

export const LEAVE_CODES = [
  'leave.view',
  'leave.create',
  'leave.update',
  'leave.delete',
  'leave.approve',
] as const;

export interface LeaveAccess {
  /** Any `leave.*` code at any branch (AD-NAV-02): the *Team › Leave* entry. */
  readonly any: boolean;
  /** `leave.view⁺` of the context: the Team list. */
  readonly views: boolean;
  /** `leave.create`: *Request leave for someone*. */
  readonly creates: boolean;
  /** `leave.update` | `leave.delete` | `leave.approve` over the context, for the rule of one leave. */
  readonly can: (code: (typeof LEAVE_CODES)[number]) => boolean;
  /** The actions of the drawer for one leave (D10 "the actions of the spec"). */
  readonly actions: (leave: Leave) => LeaveActions;
}

export interface LeaveActions {
  readonly edit: boolean;
  readonly cancel: boolean;
  readonly approve: boolean;
  readonly reject: boolean;
}

/**
 * Any `leave.*` code at any branch (AD-NAV-02): the *Team › Leave* entry of the rail and of More. Needs
 * the grants only — the rail is built above the branch context.
 */
export function useHasLeaveCode(): boolean {
  const can = useCan();
  return LEAVE_CODES.some((code) => can(code));
}

export function useLeaveAccess(): LeaveAccess {
  const can = useCan();
  const { branchId } = useBranch();
  const me = useMe().data;
  const any = useHasLeaveCode();
  const over = (code: (typeof LEAVE_CODES)[number]) =>
    branchId === ALL_BRANCHES ? can(code) : can(code, { branchId });
  return {
    any,
    views: LEAVE_CODES.some((code) => over(code)),
    creates: over('leave.create'),
    can: over,
    actions: (leave) => {
      const pending = leave.status === LeaveStatus.PENDING;
      const own = leave.employee_id === me?.employee.id;
      // P2.LV.05 / P2.LV.06: the employee or the requester is a party and needs no code.
      const party = own || leave.requested_by_user_id === me?.user.id;
      const decides = pending && over('leave.approve') && !own;
      return {
        edit: pending && (party || over('leave.update')),
        // An APPROVED leave is cancelled by `leave.approve` only — parties get no exception (D3).
        cancel:
          leave.status === LeaveStatus.APPROVED
            ? over('leave.approve')
            : pending && (party || over('leave.delete')),
        approve: decides,
        reject: decides,
      };
    },
  };
}
