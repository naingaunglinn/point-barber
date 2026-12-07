'use client';

import { useCan } from '../session/grants';
import { STOCK_CODES } from '../stock/access';

// Who reaches what on the Stock counts screens (add-stock-counts design D13 · spec "The Stock counts screen lists
// the counts and starts one" · AD-PERM-02 · P6-RULE-01): any `stock.*` code lists the counts and opens one (a
// barber with `stock.usage` reads a blind count as text); *Start count*, the entry, the review, *Post count* and
// *Cancel count* need `stock.count` at the count's branch. The screens never show a control the API refuses; the
// API checks every request.

export interface CountAccess {
  /** Any stock code at any scope (`stock.count` included): the menu item, the list and a count. */
  readonly any: boolean;
  /** `stock.count` at the branch: *Start count*, and the entry, review, post and cancel of its count. */
  readonly canCount: (branchId: string) => boolean;
}

export function useCountAccess(): CountAccess {
  const can = useCan();
  return {
    any: STOCK_CODES.some((code) => can(code)) || can('stock.count'),
    canCount: (branchId) => can('stock.count', { branchId }),
  };
}
