// The query keys of the stock count screens (CG-UI-07 · add-stock-counts design D13): every query and
// invalidation of lib/counts takes its key from here. Invalidating `list` reloads every list page, `one(id)`
// one count, `reviewOf(id)` every filter of one review. The realtime `stock.count_updated` of part C1 invalidates
// the same keys.

export const countKeys = {
  list: ['stock-counts'] as const,
  page: (filter: object, limit: number, cursor: string | null) =>
    ['stock-counts', filter, limit, cursor] as const,
  oneAll: ['stock-count'] as const,
  one: (id: string) => ['stock-count', id] as const,
  reviewAll: ['stock-count-review'] as const,
  reviewOf: (id: string) => ['stock-count-review', id] as const,
  review: (id: string, filter: string) => ['stock-count-review', id, filter] as const,
};
