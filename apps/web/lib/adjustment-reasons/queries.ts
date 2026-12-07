'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  AdjustmentReason,
  AdjustmentReasonCreate,
  AdjustmentReasonList,
  AdjustmentReasonRename,
  AdjustmentReasonStatusChange,
} from '@point/shared';

import { api } from '../api/client';
import { stockKeys } from '../stock/stock.keys';

// The Settings › Stock adjustment reasons screen's server state (AD-STATE-01 · add-product-catalogue design
// D11): the list with the disabled rows (P6.RSN.01 `status=0&status=1`, a management read) is never treated as
// fresh — loaded again on mount and on window focus (Part 6 §11 defines no event for it). Each write
// (P6.RSN.02 – 05) invalidates every `stock-adjustment-reasons` query, so the adjustment dialogs' active list
// follows; none is optimistic.

export const adjustmentReasonKeys = {
  manage: [...stockKeys.reasonsAll, 'manage'] as const,
};

const LIVE = { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true } as const;

/** P6.RSN.01 — both statuses, in `sort_order`. Not loaded for a user the screen refuses (`enabled` false). */
export function useAdjustmentReasons(enabled = true) {
  return useQuery({
    queryKey: adjustmentReasonKeys.manage,
    queryFn: async () =>
      (await api<AdjustmentReasonList>('/stock-adjustment-reasons?status=0&status=1')).items,
    ...LIVE,
    enabled,
  });
}

function useReasonWrite<Body, Answer>(request: (body: Body) => Promise<Answer>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSettled: () => client.invalidateQueries({ queryKey: stockKeys.reasonsAll }),
  });
}

/** P6.RSN.02 — a new reason, placed last. */
export function useCreateAdjustmentReason() {
  return useReasonWrite((body: AdjustmentReasonCreate) =>
    api<AdjustmentReason>('/stock-adjustment-reasons', { method: 'POST', body }),
  );
}

/** P6.RSN.03 — a rename: the changed names and `expected_updated_at`. */
export function useRenameAdjustmentReason(id: string) {
  return useReasonWrite((body: AdjustmentReasonRename) =>
    api<AdjustmentReason>(`/stock-adjustment-reasons/${id}`, { method: 'PATCH', body }),
  );
}

/** P6.RSN.04 — disable (0) or enable (1); 409 `reason_in_use_by_setting` while a setting names the reason. */
export function useSetAdjustmentReasonStatus() {
  return useReasonWrite((change: { readonly id: string; readonly status: 0 | 1 }) => {
    const body: AdjustmentReasonStatusChange = { status: change.status };
    return api<AdjustmentReason>(`/stock-adjustment-reasons/${change.id}/status`, {
      method: 'POST',
      body,
    });
  });
}

/** P6.RSN.05 — every reason id, the disabled ones too, in the new order. */
export function useReorderAdjustmentReasons() {
  return useReasonWrite((ids: readonly string[]) =>
    api<AdjustmentReasonList>('/stock-adjustment-reasons/order', {
      method: 'PUT',
      body: { ids: [...ids] },
    }),
  );
}
