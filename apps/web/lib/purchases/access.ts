'use client';

import type { BranchSummary } from '@point/shared';

import { useCan, useGrantsMe } from '../session/grants';

// Who reaches what on the purchase screens (design D11 · AD-PERM-02): any `purchase.*` code opens *Purchases*;
// *New purchase* needs `purchase.create` at any branch, and a line offers the branches where the user holds it.

/** The five purchase codes (permissions.json). */
export const PURCHASE_CODES = [
  'purchase.view',
  'purchase.create',
  'purchase.update',
  'purchase.delete',
  'purchase.post',
] as const;

export interface PurchaseAccess {
  /** Any purchase code at any scope: the menu item and the list. */
  readonly any: boolean;
  /** `purchase.create` at any branch: *New purchase*. */
  readonly canCreate: boolean;
  /** The branches of the user's scope where a line may be added (`purchase.create`). */
  readonly createBranches: readonly BranchSummary[];
}

export function usePurchaseAccess(): PurchaseAccess {
  const can = useCan();
  const me = useGrantsMe();
  const createBranches = me.branches_in_scope.filter((branch) =>
    can('purchase.create', { branchId: branch.id }),
  );
  return {
    any: PURCHASE_CODES.some((code) => can(code)),
    canCreate: can('purchase.create'),
    createBranches,
  };
}
