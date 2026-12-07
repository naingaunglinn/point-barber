'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  CommissionPlan,
  CommissionPlanCreate,
  CommissionPlanStatus,
  CommissionPlanUpdate,
} from '@point/shared';

import { api } from '../api/client';
import { commissionKeys } from './commission.keys';

// The plan screens' server state (AD-STATE-01 · AD-RT-02 · add-commission-plans design D9): the list
// (P5.COM.01) and a plan (P5.COM.03) are never treated as fresh — loaded again on mount and on window
// focus. Each write (P5.COM.02 / 04) puts the plan it returns into the cache and invalidates the list and
// every plan. No write is optimistic (CG-UI-08).

const LIVE = { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true } as const;

export interface PlanListQuery {
  readonly statuses: readonly CommissionPlanStatus[];
  readonly archived: boolean;
}

/** `?status=1&status=0&include_archived=true` — the API's default is ACTIVE only, so the status is always sent. */
export function planListPath({ statuses, archived }: PlanListQuery): string {
  const params = new URLSearchParams();
  for (const status of statuses) params.append('status', String(status));
  if (archived) params.set('include_archived', 'true');
  return `/commission-plans?${params.toString()}`;
}

/** P5.COM.01 — the plans (`enabled` off while the caller has no commission code). */
export function usePlans(query: PlanListQuery, enabled = true) {
  const path = planListPath(query);
  return useQuery({
    queryKey: commissionKeys.list(path),
    queryFn: async () => (await api<{ items: CommissionPlan[] }>(path)).items,
    enabled,
    ...LIVE,
  });
}

/** P5.COM.03 — one plan; a refusal (403 / 404) is the page's state, so it is not retried. */
export function usePlan(id: string, enabled = true) {
  return useQuery({
    queryKey: commissionKeys.detail(id),
    queryFn: () => api<CommissionPlan>(`/commission-plans/${id}`),
    enabled,
    ...LIVE,
    retry: false,
  });
}

function usePlanWrite<Body>(request: (body: Body) => Promise<CommissionPlan>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: async (plan) => {
      client.setQueryData(commissionKeys.detail(plan.id), plan);
      await client.invalidateQueries({ queryKey: commissionKeys.all });
    },
  });
}

/** P5.COM.02 — create a plan. */
export function useCreatePlan() {
  return usePlanWrite((body: CommissionPlanCreate) =>
    api<CommissionPlan>('/commission-plans', { method: 'POST', body }),
  );
}

/** P5.COM.04 — the changed members of a plan and `expected_updated_at`. */
export function useUpdatePlan(id: string) {
  return usePlanWrite((body: CommissionPlanUpdate) =>
    api<CommissionPlan>(`/commission-plans/${id}`, { method: 'PATCH', body }),
  );
}
