'use client';

import {
  type QueryClient,
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import type {
  CountCancel,
  CountCreate,
  CountItemAdd,
  CountItemsUpdate,
  CountPost,
  CountReview,
  CountReviewFilter,
  CursorPage,
  StockCount,
  StockCountListItem,
  StockCountWithWarnings,
} from '@point/shared';
import { type PagedList, type PageSize } from '@point/ui';

import { api } from '../api/client';
import { stockKeys } from '../stock/stock.keys';
import { countKeys } from './count.keys';

// The stock count screens' server state (add-stock-counts design D13 · AD-STATE-01 · AD-PERF-03): the list, one
// count and its review are loaded again on mount and on window focus; every own write puts the count it returns
// into the cache and invalidates the lists and the review (the realtime `stock.count_updated` of part C1 does
// the same for other people's writes). A post also moves stock, so it invalidates the levels and the picker. No
// write is optimistic (CG-UI-08).

const LIVE = { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true } as const;

/** The filters of the list as P6.CNT.01 takes them. */
export interface CountsFilter {
  /** Empty = every status. */
  readonly status: readonly number[];
  /** Absent = every branch in scope. */
  readonly branchId: string | undefined;
  readonly from: string | undefined;
  readonly to: string | undefined;
}

function listPath(filter: CountsFilter, limit: PageSize, cursor: string | null): string {
  const query = new URLSearchParams();
  for (const status of filter.status) query.append('status', String(status));
  if (filter.branchId !== undefined) query.set('branch_id', filter.branchId);
  if (filter.from !== undefined) query.set('from', filter.from);
  if (filter.to !== undefined) query.set('to', filter.to);
  query.set('limit', String(limit));
  if (cursor !== null) query.set('cursor', cursor);
  return `/stock-counts?${query.toString()}`;
}

/**
 * P6.CNT.01 — a page of counts, 25 at a time with Previous / Next; a changed filter starts again. One query per
 * page, so the list is loaded again on focus and invalidated by key.
 */
export function useCounts(
  filter: CountsFilter,
): PagedList<StockCountListItem> & { readonly retry: () => void } {
  const [limit, setLimit] = useState<PageSize>(25);
  const [cursors, setCursors] = useState<readonly (string | null)[]>([null]);
  const key = JSON.stringify(filter);
  const lastKey = useRef(key);
  useEffect(() => {
    if (lastKey.current === key) return;
    lastKey.current = key;
    setCursors([null]);
  }, [key]);
  const pageIndex = cursors.length - 1;
  const cursor = cursors[pageIndex] ?? null;
  const query = useQuery({
    queryKey: countKeys.page(filter, limit, cursor),
    queryFn: () => api<CursorPage<StockCountListItem>>(listPath(filter, limit, cursor)),
    placeholderData: keepPreviousData,
    ...LIVE,
    retry: false,
  });
  const nextCursor = query.data?.next_cursor ?? null;
  const next = useCallback(() => {
    if (nextCursor !== null) setCursors((stack) => [...stack, nextCursor]);
  }, [nextCursor]);
  const previous = useCallback(
    () => setCursors((stack) => (stack.length > 1 ? stack.slice(0, -1) : stack)),
    [],
  );
  const changeLimit = useCallback((size: PageSize) => {
    setLimit(size);
    setCursors([null]);
  }, []);
  const { refetch } = query;
  const loading = query.isPending || query.isPlaceholderData;
  return {
    items: query.data?.items ?? [],
    total: query.data?.total ?? null,
    loading,
    error: query.error,
    pageIndex,
    limit,
    hasNext: !loading && nextCursor !== null,
    hasPrevious: pageIndex > 0,
    next,
    previous,
    setLimit: changeLimit,
    retry: () => void refetch(),
  };
}

/** P6.CNT.03 — one count (blind while IN_PROGRESS); a refusal (403 / 404) is the page's state, so it is not retried. */
export function useCount(id: string) {
  return useQuery({
    queryKey: countKeys.one(id),
    queryFn: () => api<StockCount>(`/stock-counts/${id}`),
    ...LIVE,
    retry: false,
  });
}

/**
 * P6.CNT.06 — the review of one count with the filter of its tab. Only a `stock.count` holder may ask (the
 * route needs the code), so the caller passes `enabled` false for a reader.
 */
export function useCountReview(id: string, filter: CountReviewFilter, enabled: boolean) {
  return useQuery({
    queryKey: countKeys.review(id, filter),
    queryFn: () => api<CountReview>(`/stock-counts/${id}/review?filter=${filter}`),
    enabled,
    placeholderData: keepPreviousData,
    ...LIVE,
    retry: false,
  });
}

/**
 * An answer into the cache — unless the cache already holds a newer one. Each write of a count bumps its header
 * `updated_at`, so an answer that arrives after a later one (two lines saved close together) is stale and must
 * not roll the screen back.
 */
export function storeCount(client: QueryClient, count: StockCount): void {
  const held = client.getQueryData<StockCount>(countKeys.one(count.id));
  if (held !== undefined && Date.parse(held.updated_at) > Date.parse(count.updated_at)) return;
  client.setQueryData(countKeys.one(count.id), count);
}

/**
 * After an own write: the count it returned, and the lists and review that may now differ. The refetches run on
 * their own, so the caller (a line waiting in the CN5 queue) is not held back by them.
 */
function useAfterWrite() {
  const client = useQueryClient();
  return (count: StockCount, movesStock = false) => {
    storeCount(client, count);
    void client.invalidateQueries({ queryKey: countKeys.list });
    void client.invalidateQueries({ queryKey: countKeys.reviewOf(count.id) });
    if (movesStock) {
      void client.invalidateQueries({ queryKey: stockKeys.levels });
      void client.invalidateQueries({ queryKey: stockKeys.pickerAll });
    }
  };
}

/** P6.CNT.02 — start a count; the answer is blind. */
export function useStartCount() {
  const after = useAfterWrite();
  return useMutation({
    mutationFn: (body: CountCreate) => api<StockCount>('/stock-counts', { method: 'POST', body }),
    onSuccess: (count) => after(count),
  });
}

/** P6.CNT.04 — the lines of one request; the screen sends one line at a time (CN5). */
export function useUpdateCountItems(id: string) {
  const after = useAfterWrite();
  return useMutation({
    mutationFn: (body: CountItemsUpdate) =>
      api<StockCount>(`/stock-counts/${id}/items`, { method: 'PATCH', body }),
    onSuccess: (count) => after(count),
  });
}

/** P6.CNT.05 — a product found on the shelf. */
export function useAddCountItem(id: string) {
  const after = useAfterWrite();
  return useMutation({
    mutationFn: (body: CountItemAdd) =>
      api<StockCount>(`/stock-counts/${id}/items`, { method: 'POST', body }),
    onSuccess: (count) => after(count),
  });
}

/** P6.CNT.07 — post: the differences go to the ledger; the answer carries the warnings. */
export function usePostCount(id: string) {
  const after = useAfterWrite();
  return useMutation({
    mutationFn: (body: CountPost) =>
      api<StockCountWithWarnings>(`/stock-counts/${id}/post`, { method: 'POST', body }),
    onSuccess: (count) => after(count, true),
  });
}

/** P6.CNT.08 — cancel with a reason. */
export function useCancelCount(id: string) {
  const after = useAfterWrite();
  return useMutation({
    mutationFn: (body: CountCancel) =>
      api<StockCount>(`/stock-counts/${id}/cancel`, { method: 'POST', body }),
    onSuccess: (count) => after(count),
  });
}
