// The query keys of the commission screens (CG-UI-07 · add-commission-plans design D9): every query and
// invalidation of lib/commission takes its key from here. Invalidating `all` reloads the list and every plan.

export const commissionKeys = {
  all: ['commission-plans'] as const,
  list: (query: string) => ['commission-plans', 'list', query] as const,
  detail: (id: string) => ['commission-plans', 'detail', id] as const,
};
