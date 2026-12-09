'use client';

import { useQuery } from '@tanstack/react-query';

import type {
  AttendanceRecord,
  AttendanceRecordPage,
  AttendanceToday,
  EmployeePickDto,
} from '@point/shared';
import type { PageSize } from '@point/ui';

import { api } from '../api/client';
import { attendanceKeys } from './attendance.keys';
import { pagedList, usePaging } from './paging';

// The managers' attendance screens' server state (AD-STATE-01 · AD-PERF-03 · add-attendance-records design
// D10): "who is in" (P5.ATR.09), the records list (P5.ATR.01) and one record (P5.ATR.02) are never treated as
// fresh — loaded again on mount and on focus. The writes and the evidence come with the next part; the realtime
// map follows with part B3.

const LIVE = { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true } as const;

/** The filters of the Records view as P5.ATR.01 takes them; `branchId` null = every branch of the scope. */
export interface RecordsFilter {
  readonly branchId: string | null;
  readonly employeeId: string | null;
  readonly from: string | null;
  readonly to: string | null;
  readonly method: number | null;
  readonly open: boolean;
  readonly includeVoided: boolean;
}

function recordsPath(
  filter: RecordsFilter,
  request: { readonly limit: PageSize; readonly cursor: string | null },
): string {
  const query = new URLSearchParams();
  if (filter.branchId !== null) query.set('branch_id', filter.branchId);
  if (filter.employeeId !== null) query.set('employee_id', filter.employeeId);
  if (filter.from !== null) query.set('from', filter.from);
  if (filter.to !== null) query.set('to', filter.to);
  if (filter.method !== null) query.set('method', String(filter.method));
  if (filter.open) query.set('open', 'true');
  if (filter.includeVoided) query.set('include_voided', 'true');
  query.set('limit', String(request.limit));
  if (request.cursor !== null) query.set('cursor', request.cursor);
  return `/attendance/records?${query.toString()}`;
}

/** P5.ATR.09 — "who is in" today at one branch (`branchId` null: no request). */
export function useAttendanceToday(branchId: string | null) {
  return useQuery({
    queryKey: attendanceKeys.today(branchId ?? ''),
    queryFn: () => api<AttendanceToday>(`/attendance/today?branch_id=${branchId ?? ''}`),
    enabled: branchId !== null,
    ...LIVE,
    retry: false,
  });
}

/** P5.ATR.01 — the records of the caller's branches, distances only, 25 at a time. */
export function useAttendanceRecords(filter: RecordsFilter, enabled = true) {
  const paging = usePaging(filter);
  const { limit, cursor } = paging;
  const query = useQuery({
    queryKey: attendanceKeys.recordsPage({ ...filter, limit, cursor }),
    queryFn: () => api<AttendanceRecordPage>(recordsPath(filter, { limit, cursor })),
    enabled,
    ...LIVE,
    retry: false,
  });
  return pagedList(paging, query);
}

/** P5.ATR.02 — one record; coordinates only for `attendance.update` holders and the employee. */
export function useAttendanceRecord(id: string) {
  return useQuery({
    queryKey: attendanceKeys.record(id),
    queryFn: () => api<AttendanceRecord>(`/attendance/records/${id}`),
    ...LIVE,
    retry: false,
  });
}

/** P1.EMP.09 — the employees of the branch on the date, for the form's picker. */
export function useAttendanceEmployees(branchId: string | null, date: string) {
  return useQuery({
    queryKey: attendanceKeys.employees(branchId ?? '', date),
    queryFn: async () => {
      const query = new URLSearchParams({ date });
      if (branchId !== null) query.set('branch_id', branchId);
      return (await api<{ items: EmployeePickDto[] }>(`/employees/pickable?${query.toString()}`))
        .items;
    },
    ...LIVE,
    retry: false,
  });
}
