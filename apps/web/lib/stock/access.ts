'use client';

import { useCan } from '../session/grants';

// Who reaches what on the Stock screens (add-stock-levels-usage design D14 · AD-PERM-02 · AD-PERM-03 ·
// P6-RULE-01): any `stock.*` code opens *Stock levels* (`stock.view⁺`, read-only for a barber with only
// `stock.usage`); *Set threshold* needs `stock.update` and *Adjust* `stock.adjust`, each for the row's branch.
// The screens never show a control the API refuses; the API checks every request.

/** The four stock codes (permissions.json). */
export const STOCK_CODES = ['stock.view', 'stock.update', 'stock.usage', 'stock.adjust'] as const;

export interface StockAccess {
  /** Any stock code at any scope: the menu item and the levels screen. */
  readonly any: boolean;
  /** `stock.update` at the branch: *Set threshold*. */
  readonly canUpdate: (branchId: string) => boolean;
  /** `stock.adjust` at the branch: *Adjust*. */
  readonly canAdjust: (branchId: string) => boolean;
}

export function useStockAccess(): StockAccess {
  const can = useCan();
  return {
    any: STOCK_CODES.some((code) => can(code)),
    canUpdate: (branchId) => can('stock.update', { branchId }),
    canAdjust: (branchId) => can('stock.adjust', { branchId }),
  };
}
