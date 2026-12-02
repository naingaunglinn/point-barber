// The query keys of the purchase screens (CG-UI-07 · add-purchases design D11): every query and invalidation of
// lib/purchases takes its key from here. `list` reloads every purchases list, `detail` one purchase page, `waiting`
// the Approvals inbox's count (part C) and `suppliers` the supplier choice of the form.

export const purchaseKeys = {
  list: ['purchases'] as const,
  detailAll: ['purchase'] as const,
  detail: (id: string) => ['purchase', id] as const,
  suppliers: (q: string) => ['supplier-picker', q] as const,
  waiting: ['purchases-waiting'] as const,
};
