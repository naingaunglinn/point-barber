'use client';

import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  EligibilityMatrix,
  EligibilitySetRequest,
  EligibilitySetResponse,
  EmployeeEligibilities,
  ServiceDto,
} from '@point/shared';

import { api } from '../api/client';
import { priceKeys } from '../prices/prices.keys';
import { eligibilityKeys } from './eligibility.keys';

// The Settings › Eligibility screen's server state (AD-STATE-01 · add-service-eligibility design D6): the
// matrix of a branch as of a date (P2.ELG.01), never treated as fresh — loaded again on mount and on window
// focus, since no realtime event reaches the screen yet (`eligibility.changed` waits for the realtime
// gateway). The bulk set (P2.ELG.02) answers with the matrix as of its `effective_from`, which replaces the
// grid; none is optimistic.

/** P2.ELG.01 — `enabled` is false for a user the screen refuses and until the branch is known. */
export function useEligibilityMatrix(branchId: string | undefined, asOf: string, enabled = true) {
  return useQuery({
    queryKey: eligibilityKeys.matrix(branchId ?? '', asOf),
    queryFn: () => api<EligibilityMatrix>(`/branches/${branchId}/eligibilities?as_of=${asOf}`),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    enabled: enabled && branchId !== undefined,
  });
}

/** P2.ELG.02 — the changed cells from `effective_from`; the answer is cached as that date's matrix. */
export function useSetEligibility(branchId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: EligibilitySetRequest) =>
      api<EligibilitySetResponse>(`/branches/${branchId}/eligibilities/set`, {
        method: 'POST',
        body,
      }),
    onSuccess: (response, body) => {
      const matrix: EligibilityMatrix = response;
      client.setQueryData(eligibilityKeys.matrix(branchId, body.effective_from), matrix);
      // The matrices of other dates of this branch now differ: load them again when opened.
      void client.invalidateQueries({
        queryKey: eligibilityKeys.branch(branchId),
        predicate: (query) => query.queryKey[2] !== body.effective_from,
      });
    },
  });
}

/**
 * P2.ELG.03 — the rows of one employee for the Services tab: effective today, or every non-archived row with
 * `include_history=true`. Loaded again on mount and on window focus (no realtime event reaches the tab yet).
 */
export function useEmployeeEligibilities(employeeId: string, history: boolean) {
  return useQuery({
    queryKey: eligibilityKeys.employee(employeeId, history),
    queryFn: () =>
      api<EmployeeEligibilities>(
        `/employees/${employeeId}/eligibilities${history ? '?include_history=true' : ''}`,
      ),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
}

/**
 * The names of the services a list of rows points at (P2.SVC.03, any staff): one read per service, shared with
 * the price page's cache. `data` is by id once every name is known.
 */
export function useServiceNames(serviceIds: readonly string[]) {
  const results = useQueries({
    queries: serviceIds.map((serviceId) => ({
      queryKey: priceKeys.detail(serviceId),
      queryFn: () => api<ServiceDto>(`/services/${serviceId}`),
    })),
  });
  const failed = results.find((result) => result.isError);
  return {
    isPending: results.some((result) => result.isPending),
    error: failed === undefined ? null : failed.error,
    refetch: () => Promise.all(results.map((result) => result.refetch())),
    names: new Map(
      results.flatMap((result) =>
        result.data === undefined ? [] : [[result.data.id, result.data] as const],
      ),
    ),
  };
}
