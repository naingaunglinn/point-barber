'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  BranchAssignment,
  EmployeeListItem,
  PatternSet,
  PatternSetWrite,
  Roster,
  ScheduleWarning,
} from '@point/shared';

import { api } from '../api/client';
import { scheduleKeys } from './schedule.keys';

// The schedule screens' server state (AD-STATE-01 · AD-RT-02 · add-schedule-patterns design D9): the pattern
// (P2.PAT.01), the employees of a branch and an employee's assignments (Part 1) and the own shifts
// (P2.SHF.02) are never treated as fresh — loaded again on mount and on window focus; the screens that
// refetch on `schedule.changed` come with add-schedule-roster. The save (P2.PAT.02) is not optimistic.

const LIVE = { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true } as const;

/** The answer of P2.PAT.02: the set effective on `effective_from` and the warnings of the regeneration. */
export type PatternSaved = PatternSet & { readonly warnings: readonly ScheduleWarning[] };

/** P2.PAT.01 — the set effective today, with every set of the employee when `history` is on. */
export function usePattern(employeeId: string | null, history: boolean) {
  return useQuery({
    queryKey: scheduleKeys.pattern(employeeId ?? '', history),
    queryFn: () =>
      api<PatternSet>(
        `/employees/${employeeId ?? ''}/schedule-pattern${history ? '?include_history=true' : ''}`,
      ),
    enabled: employeeId !== null,
    ...LIVE,
    retry: false,
  });
}

/** P1.EMP.01 — the active employees assigned to the branch (the combobox of the header). */
export function useBranchEmployees(branchId: string | null) {
  return useQuery({
    queryKey: scheduleKeys.employees(branchId ?? ''),
    queryFn: async () =>
      (
        await api<{ items: EmployeeListItem[] }>(
          `/employees?branch_id=${branchId ?? ''}&status=1&limit=100`,
        )
      ).items,
    enabled: branchId !== null,
    ...LIVE,
    retry: false,
  });
}

/** P1.EMP.06 — the employee's branch assignments, ended ones included. */
export function useAssignments(employeeId: string | null) {
  return useQuery({
    queryKey: scheduleKeys.assignments(employeeId ?? ''),
    queryFn: async () =>
      (await api<{ items: BranchAssignment[] }>(`/employees/${employeeId ?? ''}/branches`)).items,
    enabled: employeeId !== null,
    ...LIVE,
    retry: false,
  });
}

/** P2.PAT.02 — save the set from `effective_from`; every pattern and roster read loads again. */
export function useSavePattern(employeeId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: PatternSetWrite) =>
      api<PatternSaved>(`/employees/${employeeId}/schedule-pattern`, { method: 'PUT', body }),
    onSuccess: () => client.invalidateQueries({ queryKey: scheduleKeys.all }),
  });
}

/** P2.SHF.02 — the caller's own shifts and the closures of their branches, `from` … `to`. */
export function useMyShifts(from: string, to: string) {
  return useQuery({
    queryKey: scheduleKeys.mine(from, to),
    queryFn: () => api<Roster>(`/me/shifts?from=${from}&to=${to}`),
    ...LIVE,
  });
}
