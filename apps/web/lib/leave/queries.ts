'use client';

import { type UseQueryResult, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import type {
  CursorPage,
  EmployeePickDto,
  Leave,
  LeaveAffectedBooking,
  LeaveApproveBody,
  LeaveCancelBody,
  LeaveCreateBody,
  LeaveRejectBody,
  LeaveType,
  LeaveUpdateBody,
} from '@point/shared';
import type { PagedList, PageSize } from '@point/ui';

import { api } from '../api/client';
import { LEAVE_INVALIDATIONS, leaveKeys } from './leave.keys';

// The leave screens' server state (AD-STATE-01 · AD-PERF-03 · AD-RT-02 · add-leave-requests design D10):
// the lists (P2.LV.01 / 02), one leave (P2.LV.04) and its affected bookings (P2.LV.09) are never treated as
// fresh — loaded again on mount and on window focus; the `useRealtime()` map of `leave.*` events follows
// with part B2 (`leave-map.ts`). Each own write (P2.LV.03 / 05 – 08) invalidates the three key prefixes of `leaveKeys`; none
// is optimistic (CG-UI-08).

const LIVE = { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true } as const;

/** The filters of Team › Leave as P2.LV.01 takes them; `branchId` null = all (company-wide). */
export interface LeavesFilter {
  readonly branchId: string | null;
  readonly employeeId: string | null;
  readonly status: readonly number[];
  readonly from: string | null;
  readonly to: string | null;
}

const has = (value: string | null | undefined): value is string =>
  value !== undefined && value !== null;

function pagePath(
  base: string,
  filter: Partial<LeavesFilter>,
  request: { readonly limit: PageSize; readonly cursor: string | null },
): string {
  const query = new URLSearchParams();
  if (has(filter.branchId)) query.set('branch_id', filter.branchId);
  if (has(filter.employeeId)) query.set('employee_id', filter.employeeId);
  for (const code of filter.status ?? []) query.append('status', String(code));
  if (has(filter.from)) query.set('from', filter.from);
  if (has(filter.to)) query.set('to', filter.to);
  query.set('limit', String(request.limit));
  if (request.cursor !== null) query.set('cursor', request.cursor);
  return `${base}?${query.toString()}`;
}

/**
 * The paging state of a cursor-paged list (the page — its cursor and size — is part of the query key, so an
 * invalidation of the list's prefix loads the page on screen again): 25 rows by default, "Previous" walks
 * back the cursors already visited, a changed filter starts again from the first page.
 */
function usePaging(filter: object) {
  const [limit, setLimit] = useState<PageSize>(25);
  const [cursors, setCursors] = useState<readonly (string | null)[]>([null]);
  const resetKey = JSON.stringify(filter);
  const [seen, setSeen] = useState(resetKey);
  useEffect(() => {
    if (seen === resetKey) return;
    setSeen(resetKey);
    setCursors([null]);
  }, [seen, resetKey]);
  const pageIndex = cursors.length - 1;
  return { limit, setLimit, cursors, setCursors, pageIndex, cursor: cursors[pageIndex] ?? null };
}

type Paging = ReturnType<typeof usePaging>;

/** The page on screen as the shared `Pagination` takes it. */
function pagedList(
  paging: Paging,
  query: UseQueryResult<CursorPage<Leave>>,
  enabled: boolean,
): PagedList<Leave> & { readonly retry: () => void } {
  const following = query.data?.next_cursor ?? null;
  return {
    items: query.data?.items ?? [],
    total: query.data?.total ?? null,
    loading: query.isPending && enabled,
    error: query.data === undefined && query.isError ? query.error : null,
    pageIndex: paging.pageIndex,
    limit: paging.limit,
    hasNext: following !== null,
    hasPrevious: paging.pageIndex > 0,
    next: () => {
      if (following !== null) paging.setCursors((stack) => [...stack, following]);
    },
    previous: () => paging.setCursors((stack) => (stack.length > 1 ? stack.slice(0, -1) : stack)),
    setLimit: (size) => {
      paging.setLimit(size);
      paging.setCursors([null]);
    },
    retry: () => void query.refetch(),
  };
}

/** P2.LV.02 — the caller's own leaves, newest first, 25 at a time. */
export function useMyLeaves(status: readonly number[] = []) {
  const paging = usePaging({ status });
  const { limit, cursor } = paging;
  const query = useQuery({
    queryKey: leaveKeys.minePage({ status, limit, cursor }),
    queryFn: () => api<CursorPage<Leave>>(pagePath('/me/leaves', { status }, { limit, cursor })),
    ...LIVE,
    retry: false,
  });
  return pagedList(paging, query, true);
}

/** P2.LV.01 — the leaves of the employees in the caller's scope (`enabled` false: no request). */
export function useLeaves(filter: LeavesFilter, enabled = true) {
  const paging = usePaging(filter);
  const { limit, cursor } = paging;
  const query = useQuery({
    queryKey: leaveKeys.teamPage({ ...filter, limit, cursor }),
    queryFn: () => api<CursorPage<Leave>>(pagePath('/leaves', filter, { limit, cursor })),
    ...LIVE,
    retry: false,
    enabled,
  });
  return pagedList(paging, query, enabled);
}

/** P2.LV.04 — one leave with its affected bookings; a refusal (403 / 404) is the page's state. */
export function useLeave(id: string) {
  return useQuery({
    queryKey: leaveKeys.detail(id),
    queryFn: () => api<Leave>(`/leaves/${id}`),
    ...LIVE,
    retry: false,
  });
}

/** P2.LV.04 as a request: the form's Reload after a 409 `conflict` (the stored leave, never from cache). */
export function fetchLeave(id: string): Promise<Leave> {
  return api<Leave>(`/leaves/${id}`);
}

/** P2.LV.09 — the bookings that fall inside the leave's covered time (a PENDING / APPROVED leave only). */
export function useAffectedBookings(id: string, enabled = true) {
  return useQuery({
    queryKey: leaveKeys.affected(id),
    queryFn: async () =>
      (await api<{ items: LeaveAffectedBooking[] }>(`/leaves/${id}/affected-bookings`)).items,
    ...LIVE,
    retry: false,
    enabled,
  });
}

/** P2.LVT.01 — the ACTIVE leave types in their order, readable by any staff member. */
export function useActiveLeaveTypes() {
  return useQuery({
    queryKey: leaveKeys.types,
    queryFn: async () => (await api<{ items: LeaveType[] }>('/leave-types?status=1')).items,
    ...LIVE,
    retry: false,
  });
}

/** P1.EMP.09 — the employees of the branch on the date (an absent branch: the caller's read scope). */
export function useLeaveEmployees(branchId: string | null, date: string, enabled = true) {
  return useQuery({
    queryKey: leaveKeys.employees(branchId ?? '', date),
    queryFn: async () => {
      const query = new URLSearchParams({ date });
      if (branchId !== null) query.set('branch_id', branchId);
      return (await api<{ items: EmployeePickDto[] }>(`/employees/pickable?${query.toString()}`))
        .items;
    },
    ...LIVE,
    retry: false,
    enabled,
  });
}

/**
 * One write, never optimistic: afterwards both lists and the drawer's reads load again — whatever the
 * outcome, since a refused write may mean the screen was stale (409, 422 `leave_not_pending`).
 */
function useLeaveWrite<Body>(request: (body: Body) => Promise<Leave>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSettled: () =>
      Promise.all(LEAVE_INVALIDATIONS.map((queryKey) => client.invalidateQueries({ queryKey }))),
  });
}

/** P2.LV.03 — request a leave (`employee_id` absent = the caller's own). */
export function useRequestLeave() {
  return useLeaveWrite((body: LeaveCreateBody) => api<Leave>('/leaves', { method: 'POST', body }));
}

/** P2.LV.05 — the changed members of a PENDING leave and `expected_updated_at`. */
export function useUpdateLeave(id: string) {
  return useLeaveWrite((body: LeaveUpdateBody) =>
    api<Leave>(`/leaves/${id}`, { method: 'PATCH', body }),
  );
}

/** P2.LV.06 — cancel; `note` is for the audit only. */
export function useCancelLeave(id: string) {
  return useLeaveWrite((body: LeaveCancelBody) =>
    api<Leave>(`/leaves/${id}/cancel`, { method: 'POST', body }),
  );
}

/** P2.LV.07 — approve, with the optional note. */
export function useApproveLeave(id: string) {
  return useLeaveWrite((body: LeaveApproveBody) =>
    api<Leave>(`/leaves/${id}/approve`, { method: 'POST', body }),
  );
}

/** P2.LV.08 — reject, the note is required. */
export function useRejectLeave(id: string) {
  return useLeaveWrite((body: LeaveRejectBody) =>
    api<Leave>(`/leaves/${id}/reject`, { method: 'POST', body }),
  );
}
