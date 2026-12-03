'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import type {
  AdjustmentCreate,
  AdjustmentReasonList,
  CursorPage,
  MovementResult,
  PickerPurpose,
  ProductCategoryList,
  ProductPick,
  StockLevel,
  StockLevelUpdate,
  StockState,
} from '@point/shared';
import { type PagedList, type PageSize, usePagedList } from '@point/ui';

import { api } from '../api/client';
import { stockKeys } from './stock.keys';

// The stock screens' server state (add-stock-levels-usage design D14 · AD-STATE-01 · AD-PERF-03): lists and
// the picker are loaded again on mount and on window focus; every own write invalidates the levels and the
// picker (the realtime `stock.changed` of part B3 does the same for other people's writes). No write is
// optimistic (CG-UI-08).

const LIVE = { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true } as const;

/** The filters of the levels list as P6.STK.01 takes them. */
export interface LevelsFilter {
  /** Absent = every branch in scope (the existing rows). */
  readonly branchId: string | undefined;
  readonly q: string;
  readonly states: readonly StockState[];
  readonly sellable: boolean | undefined;
  readonly categoryId: string | undefined;
  readonly includeZero: boolean;
  /** Loads 100 rows, so a screen opened from a notification can find its product among them. */
  readonly wide?: boolean;
}

function levelsPath(filter: LevelsFilter, limit: PageSize, cursor: string | null): string {
  const query = new URLSearchParams();
  if (filter.branchId !== undefined) query.set('branch_id', filter.branchId);
  if (filter.q.trim() !== '') query.set('q', filter.q.trim());
  for (const state of filter.states) query.append('state', state);
  if (filter.sellable !== undefined) query.set('sellable', String(filter.sellable));
  if (filter.categoryId !== undefined) query.set('category_id', filter.categoryId);
  if (!filter.includeZero) query.set('include_zero', 'false');
  query.set('limit', String(limit));
  if (cursor !== null) query.set('cursor', cursor);
  return `/stock-levels?${query.toString()}`;
}

/** P6.STK.01 — a page of levels, 25 at a time with Previous / Next; a changed filter starts again. */
export function useStockLevels(
  filter: LevelsFilter,
): PagedList<StockLevel> & { readonly retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([
    filter.branchId,
    filter.q.trim(),
    filter.states,
    filter.sellable,
    filter.categoryId,
    filter.includeZero,
    attempt,
  ]);
  const list = usePagedList<StockLevel>({
    fetchPage: ({ limit, cursor }) =>
      api<CursorPage<StockLevel>>(levelsPath(filter, limit, cursor)),
    ...(filter.wide === true ? { limit: 100 as const } : {}),
    resetKey: key,
  });
  return { ...list, retry: () => setAttempt((value) => value + 1) };
}

export interface PickerQuery {
  readonly branchId: string;
  readonly purpose: PickerPurpose;
  readonly q: string;
  readonly categoryId: string;
}

/** P6.PRD.02 — the products of one form's picker with their quantity at the branch. */
export function useProductPicker(query: PickerQuery) {
  return useQuery({
    queryKey: stockKeys.picker(query.branchId, query.purpose, query.q, query.categoryId),
    queryFn: async () => {
      const params = new URLSearchParams({ branch_id: query.branchId, purpose: query.purpose });
      if (query.q.trim() !== '') params.set('q', query.q.trim());
      if (query.categoryId !== '') params.set('category_id', query.categoryId);
      return (await api<{ items: ProductPick[] }>(`/products/picker?${params.toString()}`)).items;
    },
    placeholderData: keepPreviousData,
    ...LIVE,
    retry: false,
  });
}

/** P6.CAT.01 — the ACTIVE categories, in order: the picker's and the levels list's category filter. */
export function useProductCategories() {
  return useQuery({
    queryKey: stockKeys.categories,
    queryFn: async () => (await api<ProductCategoryList>('/product-categories')).items,
    retry: false,
  });
}

/** P6.RSN.01 — the ACTIVE adjustment reasons, in order; `enabled` false where a row may not need them. */
export function useAdjustmentReasons(enabled = true) {
  return useQuery({
    queryKey: stockKeys.reasons,
    queryFn: async () =>
      (await api<AdjustmentReasonList>('/stock-adjustment-reasons?status=1')).items,
    enabled,
    retry: false,
  });
}

/** P6.STK.02 — the branch threshold of one row (null = the product default). */
export function useSetThreshold() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { branchId: string; productId: string; body: StockLevelUpdate }) =>
      api<StockLevel>(`/stock-levels/${input.branchId}/${input.productId}`, {
        method: 'PATCH',
        body: input.body,
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: stockKeys.levels }),
  });
}

/** P6.STK.07 — a manual adjustment; `key` is kept by the dialog from opening to the answer (AD-NET-01). */
export function useAdjustStock() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { body: AdjustmentCreate; key: string }) =>
      api<MovementResult>('/stock-adjustments', {
        method: 'POST',
        body: input.body,
        headers: { 'Idempotency-Key': input.key },
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: stockKeys.levels });
      await client.invalidateQueries({ queryKey: stockKeys.pickerAll });
    },
  });
}
