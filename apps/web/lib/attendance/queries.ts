'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  AttendanceQr,
  AttendanceRecord,
  AttendanceStatus,
  ClockInBody,
  ClockOutBody,
  MyAttendance,
} from '@point/shared';

import { api } from '../api/client';
import { attendanceKeys } from './attendance.keys';

// The own clock's server state (AD-ATT-01 · AD-STATE-01 · add-attendance-clock design D10): the status
// (P5.ATT.01) is never treated as fresh — loaded again on mount and on focus, so the clock screen and the
// Today chip agree with the server; the two clock calls (P5.ATT.02 / 03) are not optimistic and, answered or
// refused, load the status again. The client sends no time and no employee: the session and the server's
// clock decide (D-ATT-06 · P5-RULE-13). A clock mutation is dropped as soon as it settles (`gcTime: 0`), so the
// position it carried does not outlive the flow (design D10).

const LIVE = { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true } as const;

/** P5.ATT.01 — the mode, the open record, today's work blocks and the branches of today. */
export function useAttendanceStatus() {
  return useQuery({
    queryKey: attendanceKeys.status,
    queryFn: () => api<AttendanceStatus>('/me/attendance/status'),
    ...LIVE,
    retry: false,
  });
}

/** P5.ATT.02 — clock in with the scanned token and the position. */
export function useClockIn() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: ClockInBody) =>
      api<AttendanceRecord>('/me/attendance/clock-in', { method: 'POST', body }),
    gcTime: 0,
    onSettled: () => client.invalidateQueries({ queryKey: attendanceKeys.all }),
  });
}

/** P5.ATT.03 — clock out with the position; no QR (owner C10). */
export function useClockOut() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: ClockOutBody) =>
      api<AttendanceRecord>('/me/attendance/clock-out', { method: 'POST', body }),
    gcTime: 0,
    onSettled: () => client.invalidateQueries({ queryKey: attendanceKeys.all }),
  });
}

/** P5.ATT.04 — the caller's own records and exceptions of `from` … `to` (at most 31 dates). */
export function useMyAttendance(from: string, to: string) {
  return useQuery({
    queryKey: attendanceKeys.me(from, to),
    queryFn: () => api<MyAttendance>(`/me/attendance?from=${from}&to=${to}`),
    ...LIVE,
    retry: false,
  });
}

/**
 * P5.QR.01 — the branch's active code with its poster address, and the history without values. Held in the
 * query cache for this page view only: the token is never written to the device (AC-S3 · CG-SEC-06).
 */
export function useBranchQr(branchId: string | null) {
  return useQuery({
    queryKey: attendanceKeys.qr(branchId ?? ''),
    queryFn: () => api<AttendanceQr>(`/branches/${branchId ?? ''}/attendance-qr`),
    enabled: branchId !== null,
    ...LIVE,
    retry: false,
  });
}

/** P5.QR.02 (issue; replaces the active code) and P5.QR.03 (revoke) — each answers the branch's `AttendanceQr`. */
export function useBranchQrWrite(branchId: string) {
  const client = useQueryClient();
  const keep = (data: AttendanceQr) => client.setQueryData(attendanceKeys.qr(branchId), data);
  const issue = useMutation({
    mutationFn: () => api<AttendanceQr>(`/branches/${branchId}/attendance-qr`, { method: 'POST' }),
    onSuccess: keep,
  });
  const revoke = useMutation({
    mutationFn: (reason: string | null) =>
      api<AttendanceQr>(`/branches/${branchId}/attendance-qr/revoke`, {
        method: 'POST',
        body: reason === null ? {} : { reason },
      }),
    onSuccess: keep,
  });
  return { issue, revoke };
}
