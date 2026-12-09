'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  AttendanceEvidence,
  AttendanceRecord,
  AttendanceRecordPage,
  AttendanceToday,
  CorrectionBody,
  EmployeePickDto,
  ManualAttendanceBody,
  ManualClockOutBody,
  VoidBody,
} from '@point/shared';
import type { PageSize } from '@point/ui';

import { api } from '../api/client';
import { RECORD_INVALIDATIONS, attendanceKeys } from './attendance.keys';
import { pagedList, usePaging } from './paging';

// The managers' attendance screens' server state (AD-STATE-01 · AD-PERF-03 · add-attendance-records design
// D10): "who is in" (P5.ATR.09), the records list (P5.ATR.01), one record (P5.ATR.02) and the evidence
// (P5.ATR.07) are never treated as fresh — loaded again on mount and on focus. The four writes (P5.ATR.03 –
// 06) are never optimistic (CG-UI-08): whatever the outcome, the reads load again, since a refusal may mean
// the screen was stale. The realtime map follows with part B3.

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

/** P5.ATR.07 — that day's visits, shifts and records of one employee (no request until both are chosen). */
export function useAttendanceEvidence(employeeId: string | null, date: string | null) {
  return useQuery({
    queryKey: attendanceKeys.evidence(employeeId ?? '', date ?? ''),
    queryFn: () =>
      api<AttendanceEvidence>(
        `/attendance/evidence?employee_id=${employeeId ?? ''}&date=${date ?? ''}`,
      ),
    enabled: employeeId !== null && date !== null,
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

/** One write, never optimistic: afterwards every manager read loads again, whatever the outcome. */
function useRecordWrite<Body, Answer = AttendanceRecord>(request: (body: Body) => Promise<Answer>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSettled: () =>
      Promise.all(RECORD_INVALIDATIONS.map((queryKey) => client.invalidateQueries({ queryKey }))),
  });
}

/** P5.ATR.03 — a manager enters a day by hand. */
export function useManualAttendance() {
  return useRecordWrite((body: ManualAttendanceBody) =>
    api<AttendanceRecord>('/attendance/records', { method: 'POST', body }),
  );
}

/** P5.ATR.04 — a forgotten clock-out closed by hand. */
export function useManualClockOut(id: string) {
  return useRecordWrite((body: ManualClockOutBody) =>
    api<AttendanceRecord>(`/attendance/records/${id}/clock-out`, { method: 'POST', body }),
  );
}

/** P5.ATR.05 — a correction of the times, with the `updated_at` the screen read. */
export function useCorrectRecord(id: string) {
  return useRecordWrite((body: CorrectionBody) =>
    api<AttendanceRecord>(`/attendance/records/${id}`, { method: 'PATCH', body }),
  );
}

/** P5.ATR.06 — a wrong record is voided, never deleted. */
export function useVoidRecord(id: string) {
  return useRecordWrite((body: VoidBody) =>
    api<AttendanceRecord>(`/attendance/records/${id}/void`, { method: 'POST', body }),
  );
}
