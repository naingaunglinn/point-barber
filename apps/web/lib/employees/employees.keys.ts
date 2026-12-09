// The query keys of the employee screens (CG-UI-07 · add-employee-management design D12): every query and
// invalidation of lib/employees takes its key from here. A save invalidates `all`.

export const employeeKeys = {
  all: ['employees'] as const,
  list: (filter: string) => ['employees', 'list', filter] as const,
  detail: (id: string) => ['employees', id] as const,
  branches: (id: string) => ['employees', id, 'branches'] as const,
  sessions: (id: string) => ['employees', id, 'sessions'] as const,
  /** `GET /v1/employees/{id}/documents` (P8.DOC.01): the Documents tab. */
  documents: (id: string) => ['employee-documents', id] as const,
  /** `GET /v1/me/sessions` — the signed-in user's own devices (outside `all`: it is not an employee read). */
  mySessions: ['me', 'sessions'] as const,
};
