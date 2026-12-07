'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import type {
  EmployeeCreateBody,
  EmployeeDto,
  EmployeeStatusBody,
  EmployeeUpdateBody,
  PublicRatingBody,
  WarningDto,
} from '@point/shared';

import { api } from '../api/client';
import { employeeKeys } from './employees.keys';

// The employee writes (add-employee-management design D12 · P1.EMP.02 / 04 / 05 / 12 / 13 / 14): each puts
// the employee it answers into the cache and invalidates `['employees']` — the list, every detail, the
// branch history and the sessions. No write is optimistic (CG-UI-08); a refusal stays with the caller's form.

function useEmployeeWrite<Input>(request: (input: Input) => Promise<EmployeeDto>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: async (employee) => {
      client.setQueryData(employeeKeys.detail(employee.id), employee);
      await client.invalidateQueries({ queryKey: employeeKeys.all });
    },
  });
}

/** P1.EMP.02 — add an employee; the answer is the new `Employee` (201). */
export function useCreateEmployee() {
  return useEmployeeWrite((body: EmployeeCreateBody) =>
    api<EmployeeDto>('/employees', { method: 'POST', body }),
  );
}

/** P1.EMP.04 — only the changed members and `expected_updated_at`. */
export function useUpdateEmployee(id: string) {
  return useEmployeeWrite((body: EmployeeUpdateBody) =>
    api<EmployeeDto>(`/employees/${id}`, { method: 'PATCH', body }),
  );
}

/** P1.EMP.12 — the website rating; `null` takes it off the website. */
export function useSetPublicRating(id: string) {
  return useEmployeeWrite((body: PublicRatingBody) =>
    api<EmployeeDto>(`/employees/${id}/public-rating`, { method: 'PUT', body }),
  );
}

/** The answer of P1.EMP.05: the employee and the warnings (`future_bookings`). */
export type EmployeeWithWarnings = EmployeeDto & { readonly warnings: readonly WarningDto[] };

/** P1.EMP.05 — INACTIVE 0, ACTIVE 1, RESIGNED 2, TERMINATED 3. */
export function useSetEmployeeStatus(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: EmployeeStatusBody) =>
      api<EmployeeWithWarnings>(`/employees/${id}/status`, { method: 'POST', body }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: employeeKeys.all });
    },
  });
}

/** P1.EMP.13 — send the invite again (202, no body). */
export function useResendInvite(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>(`/employees/${id}/invite/resend`, { method: 'POST' }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: employeeKeys.all });
    },
  });
}

/** P1.EMP.14 — cancel the invite; the answer is the `Employee` with the disabled login. */
export function useCancelInvite(id: string) {
  return useEmployeeWrite(() =>
    api<EmployeeDto>(`/employees/${id}/invite/cancel`, { method: 'POST' }),
  );
}
