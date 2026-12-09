'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  AttendanceException,
  AttendanceExceptionPage,
  AttendanceSummary,
  CursorPage,
  Leave,
  ResolveBody,
} from '@point/shared';

import { api } from '../api/client';
import { RESOLVE_INVALIDATIONS, attendanceKeys } from './attendance.keys';
import { pagedList, usePaging } from './paging';

// The exceptions board's server state (AD-STATE-01 · AD-PERF-03 · add-attendance-records design D10): the list
// (P5.EXC.01), the month's counts per employee (P5.ATR.08) and the leaves an exception may be linked to (P2.LV.01)
// are never treated as fresh — loaded again on mount and on focus. The resolution (P5.EXC.02) is never optimistic
// (CG-UI-08): whatever the outcome, the board, its counts and the leave lists load again.

const LIVE = { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true } as const;

/** The filters of the board as P5.EXC.01 takes them; `branchId` null = every branch of the scope. */
export interface ExceptionsFilter {
  readonly branchId: string | null;
  readonly from: string;
  readonly to: string;
  readonly status: readonly number[];
}

function exceptionsPath(
  filter: ExceptionsFilter,
  request: { readonly limit: number; readonly cursor: string | null },
): string {
  const query = new URLSearchParams();
  if (filter.branchId !== null) query.set('branch_id', filter.branchId);
  query.set('from', filter.from);
  query.set('to', filter.to);
  for (const code of filter.status) query.append('status', String(code));
  query.set('limit', String(request.limit));
  if (request.cursor !== null) query.set('cursor', request.cursor);
  return `/attendance/exceptions?${query.toString()}`;
}

/** P5.EXC.01 — the exceptions of the caller's branches, newest first, 25 at a time. */
export function useAttendanceExceptions(filter: ExceptionsFilter, enabled = true) {
  const paging = usePaging(filter);
  const { limit, cursor } = paging;
  const query = useQuery({
    queryKey: attendanceKeys.exceptionsPage({ ...filter, limit, cursor }),
    queryFn: () => api<AttendanceExceptionPage>(exceptionsPath(filter, { limit, cursor })),
    enabled,
    ...LIVE,
    retry: false,
  });
  return pagedList<AttendanceException>(paging, query);
}

/** P5.ATR.08 — the month's counts per employee (`branchId` null: every branch of the scope). */
export function useAttendanceSummary(branchId: string | null, month: string) {
  return useQuery({
    queryKey: attendanceKeys.summary(branchId ?? '', month),
    queryFn: () =>
      api<AttendanceSummary>(
        `/attendance/summary?month=${month}${branchId === null ? '' : `&branch_id=${branchId}`}`,
      ),
    ...LIVE,
    retry: false,
  });
}

/** P2.LV.01 — the PENDING and APPROVED leaves of the employee that cover the date (no request when `enabled` is false). */
export function useCoveringLeaves(employeeId: string, date: string, enabled: boolean) {
  return useQuery({
    queryKey: attendanceKeys.coveringLeaves(employeeId, date),
    queryFn: async () =>
      (
        await api<CursorPage<Leave>>(
          `/leaves?employee_id=${employeeId}&from=${date}&to=${date}&status=1&status=2&limit=25`,
        )
      ).items,
    enabled,
    ...LIVE,
    retry: false,
  });
}

/** P5.EXC.02 — excuse, confirm, void, link to a leave (existing or new) or undo; answers the exception. */
export function useResolveException(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: ResolveBody) =>
      api<AttendanceException>(`/attendance/exceptions/${id}/resolve`, { method: 'POST', body }),
    onSettled: () =>
      Promise.all(RESOLVE_INVALIDATIONS.map((queryKey) => client.invalidateQueries({ queryKey }))),
  });
}
