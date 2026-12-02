'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import type {
  CursorPage,
  Purchase,
  PurchaseCancel,
  PurchaseCreate,
  PurchaseItemsReplace,
  PurchaseListItem,
  PurchasePost,
  PurchaseUpdate,
  SupplierPick,
} from '@point/shared';
import { type PagedList, type PageSize, usePagedList } from '@point/ui';

import { api } from '../api/client';
import { stockKeys } from '../stock/stock.keys';
import { purchaseKeys } from './purchases.keys';

// The purchase screens' server state (add-purchases design D11 · AD-STATE-01 · AD-PERF-03): lists, the page and
// the supplier choice are loaded again on mount and on window focus; every own write puts the purchase it
// returns into the cache and invalidates the lists and the waiting count (the realtime `stock.purchase_posted`
// of part C does the same for other people's writes). A post also invalidates the stock levels and the picker,
// whose quantities it changed. No write is optimistic (CG-UI-08).

const LIVE = { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true } as const;

/** The filters of the list as P6.PUR.01 takes them. */
export interface PurchasesFilter {
  /** Status codes; empty = the API's default, DRAFT and POSTED. */
  readonly statuses: readonly number[];
  /** Absent = every branch in scope. */
  readonly branchId: string | undefined;
  readonly supplierId: string | undefined;
  /** Business dates `YYYY-MM-DD`. */
  readonly from: string | undefined;
  readonly to: string | undefined;
  readonly q: string;
  readonly waiting: boolean;
}

function listPath(filter: PurchasesFilter, limit: PageSize, cursor: string | null): string {
  const query = new URLSearchParams();
  for (const status of filter.statuses) query.append('status', String(status));
  if (filter.branchId !== undefined) query.set('branch_id', filter.branchId);
  if (filter.supplierId !== undefined) query.set('supplier_id', filter.supplierId);
  if (filter.from !== undefined) query.set('from', filter.from);
  if (filter.to !== undefined) query.set('to', filter.to);
  if (filter.q.trim() !== '') query.set('q', filter.q.trim());
  if (filter.waiting) query.set('post_requested', 'true');
  query.set('limit', String(limit));
  if (cursor !== null) query.set('cursor', cursor);
  return `/purchases?${query.toString()}`;
}

/** P6.PUR.01 — a page of purchases, 25 at a time with Previous / Next; a changed filter starts again. */
export function usePurchases(
  filter: PurchasesFilter,
): PagedList<PurchaseListItem> & { readonly retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([
    filter.statuses,
    filter.branchId,
    filter.supplierId,
    filter.from,
    filter.to,
    filter.q.trim(),
    filter.waiting,
    attempt,
  ]);
  const list = usePagedList<PurchaseListItem>({
    fetchPage: ({ limit, cursor }) =>
      api<CursorPage<PurchaseListItem>>(listPath(filter, limit, cursor)),
    resetKey: key,
  });
  return { ...list, retry: () => setAttempt((value) => value + 1) };
}

/** P6.PUR.03 — one purchase; a refusal (403 / 404) is the page's state, so it is not retried. */
export function usePurchase(id: string) {
  return useQuery({
    queryKey: purchaseKeys.detail(id),
    queryFn: () => api<Purchase>(`/purchases/${id}`),
    ...LIVE,
    retry: false,
  });
}

/** P6.SUP.02 — the suppliers of the form's choice (ACTIVE, by name, at most 100). */
export function useSupplierPicker(q = '') {
  return useQuery({
    queryKey: purchaseKeys.suppliers(q),
    queryFn: async () => {
      const params = q.trim() === '' ? '' : `?${new URLSearchParams({ q: q.trim() }).toString()}`;
      return (await api<{ items: SupplierPick[] }>(`/suppliers/picker${params}`)).items;
    },
    placeholderData: keepPreviousData,
    ...LIVE,
    retry: false,
  });
}

/** What every write does with the purchase it returns. */
function useStored() {
  const client = useQueryClient();
  return async (purchase: Purchase, alsoStock = false) => {
    client.setQueryData(purchaseKeys.detail(purchase.id), purchase);
    await client.invalidateQueries({ queryKey: purchaseKeys.list });
    await client.invalidateQueries({ queryKey: purchaseKeys.waiting });
    if (alsoStock) {
      await client.invalidateQueries({ queryKey: stockKeys.levels });
      await client.invalidateQueries({ queryKey: stockKeys.pickerAll });
    }
    return purchase;
  };
}

/** P6.PUR.02 — a new draft. */
export function useCreatePurchase() {
  const stored = useStored();
  return useMutation({
    mutationFn: (body: PurchaseCreate) => api<Purchase>('/purchases', { method: 'POST', body }),
    onSuccess: (purchase) => stored(purchase),
  });
}

/** P6.PUR.04 — the header of a draft. */
export function useUpdatePurchase() {
  const stored = useStored();
  return useMutation({
    mutationFn: (input: { id: string; body: PurchaseUpdate }) =>
      api<Purchase>(`/purchases/${input.id}`, { method: 'PATCH', body: input.body }),
    onSuccess: (purchase) => stored(purchase),
  });
}

/** P6.PUR.05 — the lines of a draft, replaced by id. */
export function useReplaceItems() {
  const stored = useStored();
  return useMutation({
    mutationFn: (input: { id: string; body: PurchaseItemsReplace }) =>
      api<Purchase>(`/purchases/${input.id}/items`, { method: 'PUT', body: input.body }),
    onSuccess: (purchase) => stored(purchase),
  });
}

/** P6.PUR.06 — send to admin (no body). */
export function useRequestPost() {
  const stored = useStored();
  return useMutation({
    mutationFn: (id: string) => api<Purchase>(`/purchases/${id}/request-post`, { method: 'POST' }),
    onSuccess: (purchase) => stored(purchase),
  });
}

/** P6.PUR.07 — post: the reviewed total and the version read. */
export function usePostPurchase() {
  const stored = useStored();
  return useMutation({
    mutationFn: (input: { id: string; body: PurchasePost }) =>
      api<Purchase>(`/purchases/${input.id}/post`, { method: 'POST', body: input.body }),
    onSuccess: (purchase) => stored(purchase, true),
  });
}

/** P6.PUR.08 — cancel a draft with a reason. */
export function useCancelPurchase() {
  const stored = useStored();
  return useMutation({
    mutationFn: (input: { id: string; body: PurchaseCancel }) =>
      api<Purchase>(`/purchases/${input.id}/cancel`, { method: 'POST', body: input.body }),
    onSuccess: (purchase) => stored(purchase),
  });
}
