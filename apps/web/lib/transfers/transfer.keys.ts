// The query keys of the transfer screens (CG-UI-07 · add-stock-transfers design D11): every query and
// invalidation of lib/transfers takes its key from here. Invalidating `list` reloads every list page,
// `one(id)` one transfer, `mine` the receiver's Today card. The realtime `stock.transfer_*` (lib/transfers/transfers-map.ts)
// invalidates the same keys.

export const transferKeys = {
  list: ['stock-transfers'] as const,
  page: (filter: object, limit: number, cursor: string | null) =>
    ['stock-transfers', filter, limit, cursor] as const,
  oneAll: ['stock-transfer'] as const,
  one: (id: string) => ['stock-transfer', id] as const,
  mine: ['my-stock-transfers'] as const,
  mineBy: (status: readonly number[]) => ['my-stock-transfers', status] as const,
};
