'use client';

import { type BranchSummary, ScopeType } from '@point/shared';

import { useCan, useGrantsMe } from '../session/grants';
import { useMe } from '../session/use-me';

// add-service-prices — who reaches what on the price page and Settings › Prices (AD-PERM-02 · AD-PERM-03 ·
// AD-PERM-04 · API-PERM-02 · owner SP7): the screen never shows a control the API refuses. The branch chip
// offers the branches the caller's `price.view⁺` covers; "Change prices" and "Copy from branch…" need
// `price.update`, "Withdraw" needs `price.delete`, each for the branch shown. The API checks every request.

/** The three price codes (permissions.json): any of them, at any scope, opens the page (`price.view⁺`). */
export const PRICE_CODES = ['price.view', 'price.update', 'price.delete'] as const;

export interface PriceAccess {
  /** Any price code (price.view⁺): the menu item, the Prices tab and the page. */
  readonly any: boolean;
  /** The branches of `/me` that a price grant covers — every branch at company scope. */
  readonly branches: readonly BranchSummary[];
  readonly canUpdate: (branchId: string) => boolean;
  readonly canDelete: (branchId: string) => boolean;
}

export function usePriceAccess(): PriceAccess {
  const can = useCan();
  const grants = useGrantsMe().grants.filter((grant) =>
    (PRICE_CODES as readonly string[]).includes(grant.code),
  );
  const company = grants.some((grant) => grant.scope_type === ScopeType.COMPANY);
  const covered = new Set(grants.flatMap((grant) => grant.branch_ids));
  const inScope = useMe().data?.branches_in_scope ?? [];
  return {
    any: PRICE_CODES.some((code) => can(code)),
    branches: inScope.filter((branch) => company || covered.has(branch.id)),
    canUpdate: (branchId) => can('price.update', { branchId }),
    canDelete: (branchId) => can('price.delete', { branchId }),
  };
}
