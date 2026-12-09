// The query keys of Home (CG-UI-07 · add-dashboards design D6): all under `['dashboard']`, so one invalidation reloads
// every dashboard read (a realtime event, the five-minute safety net). Nothing under it is persisted.
export const dashboardKeys = {
  all: ['dashboard'] as const,
  overview: (branchId: string | undefined) => ['dashboard', 'overview', branchId ?? 'all'] as const,
  attention: (branchId: string | undefined) =>
    ['dashboard', 'attention', branchId ?? 'all'] as const,
  me: ['dashboard', 'me'] as const,
  approvals: ['dashboard', 'approvals'] as const,
};
