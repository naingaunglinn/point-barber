import type { EligibilityRow } from '@point/shared';

import type { EmployeeCan } from '../employees/access';
import { ELIGIBILITY_CODES } from './access';

// The Services tab of the employee page (add-service-eligibility spec "The employee detail page has a Services
// tab" · AD-EMP-02 · P2.ELG.03 · AD-PERM-02): the two rules of it that need no screen.

export interface BranchRows {
  readonly branch_id: string;
  readonly rows: readonly EligibilityRow[];
}

/**
 * The rows by branch, first appearance first. The API already orders them (branch code, catalogue order,
 * `effective_from`), so a branch's section and the two rows of a split service keep the order they came in.
 */
export function groupByBranch(rows: readonly EligibilityRow[]): BranchRows[] {
  const groups = new Map<string, EligibilityRow[]>();
  for (const row of rows) {
    const group = groups.get(row.branch_id);
    if (group === undefined) groups.set(row.branch_id, [row]);
    else group.push(row);
  }
  return [...groups].map(([branch_id, grouped]) => ({ branch_id, rows: grouped }));
}

/**
 * The tab is shown to a holder of an `eligibility.*` code that covers one of the employee's active branches
 * (the API gives the covered branches only and 404 for none). An employee at no branch has no tab.
 */
export function holdsEligibilityForEmployee(
  can: EmployeeCan,
  employeeBranchIds: readonly string[],
): boolean {
  return ELIGIBILITY_CODES.some((code) =>
    employeeBranchIds.some((branchId) => can(code, { branchId })),
  );
}
