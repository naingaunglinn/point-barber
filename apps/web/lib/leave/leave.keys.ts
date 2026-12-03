// The query keys of the leave screens (CG-UI-07 · add-leave-requests design D10): every query and
// invalidation of lib/leave takes its key from here. The four keys of D10 — `['leaves', filters]`,
// `['me', 'leaves', filters]`, `['leave', id]` and `['leave', id, 'affected']` — reduce to three prefixes,
// which every own mutation invalidates (never `['me']` alone: that is the session's own query).

export const leaveKeys = {
  /** Team › Leave (P2.LV.01): one page under `['leaves', { …filters, limit, cursor }]`. */
  team: ['leaves'] as const,
  teamPage: (filters: object) => ['leaves', filters] as const,
  /** My leave (P2.LV.02): one page under `['me', 'leaves', { …filters, limit, cursor }]`. */
  mine: ['me', 'leaves'] as const,
  minePage: (filters: object) => ['me', 'leaves', filters] as const,
  /** One leave (P2.LV.04) and its affected bookings (P2.LV.09). */
  one: ['leave'] as const,
  detail: (id: string) => ['leave', id] as const,
  affected: (id: string) => ['leave', id, 'affected'] as const,
  /** The form's pick lists: no leave read ever depends on them. */
  types: ['leave-form', 'types'] as const,
  employees: (branchId: string, date: string) =>
    ['leave-form', 'employees', branchId, date] as const,
};

/** The prefixes a leave write invalidates: both lists, and the drawer's reads. */
export const LEAVE_INVALIDATIONS = [leaveKeys.team, leaveKeys.mine, leaveKeys.one] as const;
