// The query keys of the stock screens (CG-UI-07 · add-stock-levels-usage design D14): every query and
// invalidation of lib/stock takes its key from here. Invalidating `levels` reloads every levels list;
// the realtime `stock.changed` and `stock.low` (lib/stock/stock-map.ts) invalidate the same keys.

export const stockKeys = {
  levels: ['stock-levels'] as const,
  movements: ['stock-movements'] as const,
  movement: (id: string) => ['stock-movement', id] as const,
  myUsages: ['my-stock-usages'] as const,
  /** The version query of a paged list (queries.ts `useListVersion`), below the list's own key. */
  version: (list: readonly string[]) => [...list, 'version'] as const,
  picker: (branchId: string, purpose: string, q: string, categoryId: string) =>
    ['product-picker', branchId, purpose, q, categoryId] as const,
  pickerAll: ['product-picker'] as const,
  /** Every picker query of one branch (the `stock.changed` of that branch invalidates this prefix). */
  pickerOf: (branchId: string) => ['product-picker', branchId] as const,
  reasonsAll: ['stock-adjustment-reasons'] as const,
  reasons: ['stock-adjustment-reasons', 'active'] as const,
  categories: ['product-categories', 'active'] as const,
};
