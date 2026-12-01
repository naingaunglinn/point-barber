'use client';

import { type BranchSummary, ScopeType } from '@point/shared';

import { useCan, useGrantsMe } from '../session/grants';
import { useMe } from '../session/use-me';

// add-service-eligibility — who reaches what on Settings › Eligibility (AD-PERM-02 · AD-PERM-03 ·
// AD-PERM-04 · API-PERM-07 · owner EL2): the screen never shows a control the API refuses. The branch
// selector offers the branches the caller's eligibility grants cover; Save needs `eligibility.update`
// for the branch shown. The API checks every request.

/** The two eligibility codes (permissions.json): any of them, at any scope, opens the screen. */
export const ELIGIBILITY_CODES = ['eligibility.view', 'eligibility.update'] as const;

export interface EligibilityAccess {
  /** Any eligibility code (eligibility.view⁺): the menu item and the screen. */
  readonly any: boolean;
  /** The branches of `/me` that an eligibility grant covers — every branch at company scope. */
  readonly branches: readonly BranchSummary[];
  /** `eligibility.update` for the branch: the boxes are editable; otherwise they are marks. */
  readonly canUpdate: (branchId: string) => boolean;
}

export function useEligibilityAccess(): EligibilityAccess {
  const can = useCan();
  const grants = useGrantsMe().grants.filter((grant) =>
    (ELIGIBILITY_CODES as readonly string[]).includes(grant.code),
  );
  const company = grants.some((grant) => grant.scope_type === ScopeType.COMPANY);
  const covered = new Set(grants.flatMap((grant) => grant.branch_ids));
  const inScope = useMe().data?.branches_in_scope ?? [];
  return {
    any: ELIGIBILITY_CODES.some((code) => can(code)),
    branches: inScope.filter((branch) => company || covered.has(branch.id)),
    canUpdate: (branchId) => can('eligibility.update', { branchId }),
  };
}
