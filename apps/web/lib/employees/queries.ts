'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import type {
  BranchAssignBody,
  BranchAssignment,
  BranchEndBody,
  CursorPage,
  EmployeeDto,
  EmployeeListItem,
  WarningDto,
} from '@point/shared';
import { type PagedList, type PageSize, usePagedList } from '@point/ui';

import { api } from '../api/client';
import { employeeKeys } from './employees.keys';

// The employee screens' server state (add-employee-management design D12 · P1.EMP.01): the list is paged by
// cursor, 25 rows at a time, and starts again from the first page whenever a filter changes. The detail and
// the branch assignments are read again whenever a page opens (no employee event exists, Part 1 §11), and a
// write invalidates every `['employees', …]` query. The typed hooks of the sessions and `/me/sessions` come
// with task 9.6.

const LIVE = { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true } as const;

/** The filters of the list as the API takes them (P1.EMP.01). */
export interface EmployeeListFilter {
  readonly q: string;
  readonly branchId: string | undefined;
  /** Employee status codes; empty = every status. */
  readonly status: readonly number[];
  /** `login_status` takes one value: a second choice replaces the first. */
  readonly loginStatus: number | undefined;
  /** One role (add-role-permission-matrix: the role select of the list, `role_id` of P1.EMP.01). */
  readonly roleId?: string | undefined;
}

function listPath(filter: EmployeeListFilter, limit: PageSize, cursor: string | null): string {
  const query = new URLSearchParams();
  if (filter.q.trim() !== '') query.set('q', filter.q.trim());
  if (filter.branchId !== undefined) query.set('branch_id', filter.branchId);
  for (const code of filter.status) query.append('status', String(code));
  if (filter.loginStatus !== undefined) query.set('login_status', String(filter.loginStatus));
  if (filter.roleId !== undefined) query.set('role_id', filter.roleId);
  query.set('limit', String(limit));
  if (cursor !== null) query.set('cursor', cursor);
  return `/employees?${query.toString()}`;
}

/** P1.EMP.01 — a page of employees with Previous / Next on `next_cursor`; `retry` loads it again. */
export function useEmployees(filter: EmployeeListFilter): PagedList<EmployeeListItem> & {
  readonly retry: () => void;
} {
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([
    filter.q.trim(),
    filter.branchId,
    filter.status,
    filter.loginStatus,
    filter.roleId,
    attempt,
  ]);
  const list = usePagedList<EmployeeListItem>({
    fetchPage: ({ limit, cursor }) =>
      api<CursorPage<EmployeeListItem>>(listPath(filter, limit, cursor)),
    resetKey: key,
  });
  return { ...list, retry: () => setAttempt((value) => value + 1) };
}

/** P1.EMP.03 — one employee; a refusal (403 / 404) is the page's state, so it is not retried. */
export function useEmployee(id: string) {
  return useQuery({
    queryKey: employeeKeys.detail(id),
    queryFn: () => api<EmployeeDto>(`/employees/${id}`),
    ...LIVE,
    retry: false,
  });
}

/** P1.EMP.06 — the employee's branch assignments, ended ones included. */
export function useEmployeeBranches(id: string) {
  return useQuery({
    queryKey: employeeKeys.branches(id),
    queryFn: async () =>
      (await api<{ items: BranchAssignment[] }>(`/employees/${id}/branches`)).items,
    ...LIVE,
    retry: false,
  });
}

/** P1.EMP.07 — assign a branch from `effective_from` (default today, MMT). */
export function useAssignBranch(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: BranchAssignBody) =>
      api<BranchAssignment>(`/employees/${id}/branches`, { method: 'POST', body }),
    onSuccess: () => client.invalidateQueries({ queryKey: employeeKeys.all }),
  });
}

/** The answer of P1.EMP.08: the assignment with its last day, and the warnings (`future_bookings`). */
export interface EndedAssignment extends BranchAssignment {
  readonly warnings: readonly WarningDto[];
}

/** P1.EMP.08 — end an open assignment on `effective_to`. */
export function useEndAssignment(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ assignmentId, body }: { assignmentId: string; body: BranchEndBody }) =>
      api<EndedAssignment>(`/employees/${id}/branches/${assignmentId}/end`, {
        method: 'POST',
        body,
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: employeeKeys.all }),
  });
}
