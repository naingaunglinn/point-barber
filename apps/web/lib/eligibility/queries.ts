'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  EligibilityMatrix,
  EligibilitySetRequest,
  EligibilitySetResponse,
} from '@point/shared';

import { api } from '../api/client';

// The Settings › Eligibility screen's server state (AD-STATE-01 · add-service-eligibility design D6): the
// matrix of a branch as of a date (P2.ELG.01), never treated as fresh — loaded again on mount and on window
// focus, since no realtime event reaches the screen yet (`eligibility.changed` waits for the realtime
// gateway). The bulk set (P2.ELG.02) answers with the matrix as of its `effective_from`, which replaces the
// grid; none is optimistic.

export const eligibilityKeys = {
  all: ['eligibility'] as const,
  matrix: (branchId: string, asOf: string) => ['eligibility', branchId, asOf] as const,
};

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
        queryKey: ['eligibility', branchId],
        predicate: (query) => query.queryKey[2] !== body.effective_from,
      });
    },
  });
}
