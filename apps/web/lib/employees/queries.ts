'use client';

import { useState } from 'react';

import type { CursorPage, EmployeeListItem } from '@point/shared';
import { type PagedList, type PageSize, usePagedList } from '@point/ui';

import { api } from '../api/client';

// The employee screens' server state (add-employee-management design D12 · P1.EMP.01): the list is paged by
// cursor, 25 rows at a time, and starts again from the first page whenever a filter changes. The typed hooks
// of the detail, the sessions and `/me/sessions` come with task 9.6.

/** The filters of the list as the API takes them (P1.EMP.01). */
export interface EmployeeListFilter {
  readonly q: string;
  readonly branchId: string | undefined;
  /** Employee status codes; empty = every status. */
  readonly status: readonly number[];
  /** `login_status` takes one value: a second choice replaces the first. */
  readonly loginStatus: number | undefined;
}

function listPath(filter: EmployeeListFilter, limit: PageSize, cursor: string | null): string {
  const query = new URLSearchParams();
  if (filter.q.trim() !== '') query.set('q', filter.q.trim());
  if (filter.branchId !== undefined) query.set('branch_id', filter.branchId);
  for (const code of filter.status) query.append('status', String(code));
  if (filter.loginStatus !== undefined) query.set('login_status', String(filter.loginStatus));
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
    attempt,
  ]);
  const list = usePagedList<EmployeeListItem>({
    fetchPage: ({ limit, cursor }) =>
      api<CursorPage<EmployeeListItem>>(listPath(filter, limit, cursor)),
    resetKey: key,
  });
  return { ...list, retry: () => setAttempt((value) => value + 1) };
}
