import type { BranchAssignment, BusinessDate } from '@point/shared';

// The branch assignments of an employee (add-employee-management spec "The Branches tab shows the whole
// assignment history" · D-EMP-01 · F-P1-04 · P1-RULE-11): an assignment is *open* while it has no last day
// (the database allows one open assignment per branch, F-P1-04); it is *active* on a day when that day lies
// from its first day to its last day. Dates are Myanmar business dates `YYYY-MM-DD`, so text order is date order.

export const isOpen = (assignment: BranchAssignment): boolean => assignment.effective_to === null;

/** The branches of the assignments that are active on `today` — the employee's reach (P1-RULE-11). */
export function activeBranchIds(
  assignments: readonly BranchAssignment[],
  today: BusinessDate,
): readonly string[] {
  return assignments
    .filter(
      (assignment) =>
        assignment.effective_from <= today &&
        (assignment.effective_to === null || assignment.effective_to >= today),
    )
    .map((assignment) => assignment.branch.id);
}

/** Open assignments first, then the ended ones; each group keeps the order the API gave. */
export function openFirst(assignments: readonly BranchAssignment[]): readonly BranchAssignment[] {
  return [...assignments.filter(isOpen), ...assignments.filter((a) => !isOpen(a))];
}
