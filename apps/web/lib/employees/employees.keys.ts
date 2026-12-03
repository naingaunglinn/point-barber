// The query keys of the employee screens (CG-UI-07 · add-employee-management design D12): every query and
// invalidation of lib/employees takes its key from here. A save invalidates `all`.

export const employeeKeys = {
  all: ['employees'] as const,
  list: (filter: string) => ['employees', 'list', filter] as const,
  detail: (id: string) => ['employees', id] as const,
<<<<<<< HEAD
  branches: (id: string) => ['employees', id, 'branches'] as const,
=======
>>>>>>> origin/main
};
