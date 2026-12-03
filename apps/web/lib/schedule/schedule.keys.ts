// The query keys of the schedule screens (CG-UI-07 · add-schedule-patterns design D9): every query and
// invalidation of lib/schedule takes its key from here.

export const scheduleKeys = {
  all: ['schedule'] as const,
  pattern: (employeeId: string, history: boolean) =>
    ['schedule', 'pattern', employeeId, { history }] as const,
  employees: (branchId: string) => ['schedule', 'employees', branchId] as const,
  assignments: (employeeId: string) => ['schedule', 'assignments', employeeId] as const,
  mine: (from: string, to: string) => ['schedule', 'mine', from, to] as const,
  roster: (branchId: string, employeeId: string, from: string, to: string) =>
    ['schedule', 'roster', branchId, employeeId, from, to] as const,
  conflicts: (branchId: string, from: string, to: string) =>
    ['schedule', 'conflicts', branchId, from, to] as const,
};
