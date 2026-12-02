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

// The purchase screens' server state (add-purchases design D11 · AD-PERF-03): reads load again on mount and on window
// focus; every own write puts the purchase it returns into the cache and invalidates the lists and the waiting
// count, a post also the stock levels and the picker. No write is optimistic (CG-UI-08).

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

/** A write of a purchase: the answer goes into the cache, the lists and the waiting count are loaded again. */
function usePurchaseWrite<V>(write: (value: V) => Promise<Purchase>, alsoStock = false) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSuccess: async (purchase) => {
      client.setQueryData(purchaseKeys.detail(purchase.id), purchase);
      await client.invalidateQueries({ queryKey: purchaseKeys.list });
      await client.invalidateQueries({ queryKey: purchaseKeys.waiting });
      if (alsoStock) {
        await client.invalidateQueries({ queryKey: stockKeys.levels });
        await client.invalidateQueries({ queryKey: stockKeys.pickerAll });
      }
    },
  });
}

const call = (id: string, tail: string, method: 'POST' | 'PATCH' | 'PUT', body?: unknown) =>
  api<Purchase>(`/purchases/${id}${tail}`, { method, ...(body === undefined ? {} : { body }) });

/** P6.PUR.02 — a new draft. */
export const useCreatePurchase = () =>
  usePurchaseWrite((body: PurchaseCreate) => api<Purchase>('/purchases', { method: 'POST', body }));

/** P6.PUR.04 — the header of a draft. */
export const useUpdatePurchase = () =>
  usePurchaseWrite((input: { id: string; body: PurchaseUpdate }) =>
    call(input.id, '', 'PATCH', input.body),
  );

/** P6.PUR.05 — the lines of a draft, replaced by id. */
export const useReplaceItems = () =>
  usePurchaseWrite((input: { id: string; body: PurchaseItemsReplace }) =>
    call(input.id, '/items', 'PUT', input.body),
  );

/** P6.PUR.06 — send to admin (no body). */
export const useRequestPost = () =>
  usePurchaseWrite((id: string) => call(id, '/request-post', 'POST'));

/** P6.PUR.07 — post: the reviewed total and the version read; the stock it changed is loaded again. */
export const usePostPurchase = () =>
  usePurchaseWrite(
    (input: { id: string; body: PurchasePost }) => call(input.id, '/post', 'POST', input.body),
    true,
  );

/** P6.PUR.08 — cancel a draft with a reason. */
export const useCancelPurchase = () =>
  usePurchaseWrite((input: { id: string; body: PurchaseCancel }) =>
    call(input.id, '/cancel', 'POST', input.body),
  );
