// The query keys of the role screens (CG-UI-07 · add-role-permission-matrix design D9): every query and
// invalidation of lib/roles takes its key from here. A role write invalidates `all`; an assignment or a
// revoke invalidates the employee's own keys (lib/employees), not these.

export const roleKeys = {
  all: ['roles'] as const,
  list: (archived: boolean) => ['roles', 'list', { archived }] as const,
  detail: (id: string) => ['roles', id] as const,
  /** `GET /v1/permissions` — the catalogue; it only changes with a release. */
  permissions: ['permissions'] as const,
};
