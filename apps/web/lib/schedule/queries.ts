'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  BranchAssignment,
  Conflicts,
  DayReset,
  DayResetRequest,
  EmployeeListItem,
  PatternSet,
  PatternSetWrite,
  Roster,
  ScheduleWarning,
  ShiftArchive,
  ShiftCreate,
  ShiftUpdate,
  ShiftWritten,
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

/**
 * P2.SHF.01 — the roster of `from` … `to`: `branchId` alone (the branch week), `employeeId` alone (one
 * employee across the branches) or both. Never fresh: loaded again on mount and on focus (AD-STATE-01).
 */
export function useRoster(
  filter: { readonly branchId: string | null; readonly employeeId: string | null },
  from: string,
  to: string,
) {
  const query = new URLSearchParams({ from, to });
  if (filter.branchId !== null) query.set('branch_id', filter.branchId);
  if (filter.employeeId !== null) query.set('employee_id', filter.employeeId);
  return useQuery({
    queryKey: scheduleKeys.roster(filter.branchId ?? '', filter.employeeId ?? '', from, to),
    queryFn: () => api<Roster>(`/schedule/shifts?${query.toString()}`),
    enabled: filter.branchId !== null || filter.employeeId !== null,
    ...LIVE,
    retry: false,
  });
}

/** P2.SHF.07 — the bookings of the branch that no longer fit the roster, `from` … `to` (≤ 42 dates). */
export function useConflicts(branchId: string | null, from: string, to: string, enabled: boolean) {
  return useQuery({
    queryKey: scheduleKeys.conflicts(branchId ?? '', from, to),
    queryFn: () =>
      api<Conflicts>(`/schedule/conflicts?branch_id=${branchId ?? ''}&from=${from}&to=${to}`),
    enabled: enabled && branchId !== null,
    ...LIVE,
    retry: false,
  });
}

/** What a single-day write does: add, edit, remove, or return a manual day to the pattern. */
export type ShiftWrite =
  | { readonly kind: 'create'; readonly body: ShiftCreate }
  | { readonly kind: 'update'; readonly id: string; readonly body: ShiftUpdate }
  | { readonly kind: 'archive'; readonly id: string; readonly body: ShiftArchive }
  | { readonly kind: 'reset'; readonly body: DayResetRequest };

/** The warnings of a write's answer (`bookings_outside_shift`). */
export type ShiftWriteResult = Pick<ShiftWritten | DayReset, 'warnings'>;

/**
 * P2.SHF.03 / 04 / 05 / 08 — one mutation for the four writes, never optimistic: after it the week and the
 * conflicts panel load again (the keys of `scheduleKeys.all`), whatever the outcome — a refused write may
 * mean the screen was stale (409, 423).
 */
export function useShiftWrite() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (write: ShiftWrite): Promise<ShiftWriteResult> => {
      switch (write.kind) {
        case 'create':
          return api<ShiftWritten>('/schedule/shifts', { method: 'POST', body: write.body });
        case 'update':
          return api<ShiftWritten>(`/schedule/shifts/${write.id}`, {
            method: 'PATCH',
            body: write.body,
          });
        case 'archive':
          return api<ShiftWritten>(`/schedule/shifts/${write.id}/archive`, {
            method: 'POST',
            body: write.body,
          });
        case 'reset':
          return api<DayReset>('/schedule/days/reset', { method: 'POST', body: write.body });
      }
    },
    onSettled: () => client.invalidateQueries({ queryKey: scheduleKeys.all }),
  });
}
