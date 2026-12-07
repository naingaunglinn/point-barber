'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { RevokeAllBody, SessionDto } from '@point/shared';

import { api } from '../api/client';
import { employeeKeys } from './employees.keys';

// The devices (add-employee-management design D10 / D12 · P1.EMP.15 / 16 · P1.ME.03 / 04): the sessions of an
// employee, for the Access tab, and the signed-in user's own, for *My devices*. Both are read again whenever
// their page opens (both answer `{ items }`, API Part 1) — a device can sign in or out at any time and no event tells the page.

const LIVE = { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true } as const;

/** P1.EMP.15 — the employee's unrevoked sessions. */
export function useEmployeeSessions(id: string, enabled = true) {
  return useQuery({
    queryKey: employeeKeys.sessions(id),
    queryFn: async () => (await api<{ items: SessionDto[] }>(`/employees/${id}/sessions`)).items,
    enabled,
    ...LIVE,
    retry: false,
  });
}

/** P1.EMP.16 — log the employee out of every device (204); the sessions and the detail's count load again. */
export function useRevokeAllSessions(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: RevokeAllBody = {}) =>
      api<void>(`/employees/${id}/sessions/revoke-all`, { method: 'POST', body }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: employeeKeys.sessions(id) });
      await client.invalidateQueries({ queryKey: employeeKeys.detail(id), exact: true });
    },
  });
}

/** P1.ME.03 — the signed-in user's own devices, the current one marked. */
export function useMySessions() {
  return useQuery({
    queryKey: employeeKeys.mySessions,
    queryFn: async () => (await api<{ items: SessionDto[] }>('/me/sessions')).items,
    ...LIVE,
    retry: false,
  });
}

/** P1.ME.04 — remove one of the user's own devices (204); the list loads again. */
export function useRemoveMySession() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) => api<void>(`/me/sessions/${sessionId}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: employeeKeys.mySessions });
    },
  });
}
