'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import type {
  AdjustmentCreate,
  AdjustmentReasonList,
  CursorPage,
  MovementResult,
  MovementType,
  PickerPurpose,
  ProductCategoryList,
  ProductPick,
  RecomputeBody,
  RecomputeResult,
  StockLevel,
  StockLevelUpdate,
  StockMovement,
  StockState,
  UsageCreate,
} from '@point/shared';
import { type PagedList, type PageSize, usePagedList } from '@point/ui';

import { api } from '../api/client';
import { stockKeys } from './stock.keys';

// The stock screens' server state (add-stock-levels-usage design D14 · AD-STATE-01 · AD-PERF-03): lists and
// the picker are loaded again on mount and on window focus; every own write invalidates the levels and the
// picker (the realtime `stock.changed` of part B3 does the same for other people's writes). No write is
// optimistic (CG-UI-08).

let listVersions = 0;

/**
 * A number that changes when the query key is invalidated (an own write, later the realtime `stock.changed`):
 * the paged lists hold their pages in state, so they start again from page 1 when it changes. It is made
 * once per mount; only an invalidation makes a new one (the query never goes stale by time).
 */
function useListVersion(queryKey: readonly string[]): number {
  return useQuery({
    queryKey: stockKeys.version(queryKey),
    queryFn: () => ++listVersions,
    initialData: () => ++listVersions,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
  }).data;
}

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
  const version = useListVersion(stockKeys.levels);
  const key = JSON.stringify([
    filter.branchId,
    filter.q.trim(),
    filter.states,
    filter.sellable,
    filter.categoryId,
    filter.includeZero,
    attempt,
    version,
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
    onSuccess: () => invalidateStock(client),
  });
}

/** After an own write: the levels, the movements, the picker and the barber's own usage list load again. */
async function invalidateStock(client: ReturnType<typeof useQueryClient>): Promise<void> {
  await Promise.all([
    client.invalidateQueries({ queryKey: stockKeys.levels }),
    client.invalidateQueries({ queryKey: stockKeys.movements }),
    client.invalidateQueries({ queryKey: stockKeys.pickerAll }),
    client.invalidateQueries({ queryKey: stockKeys.myUsages }),
  ]);
}

/** The filters of the movements list as P6.STK.03 takes them. */
export interface MovementsFilter {
  /** Absent = every branch in scope. */
  readonly branchId: string | undefined;
  readonly productId: string | undefined;
  readonly types: readonly MovementType[];
  /** Business dates `YYYY-MM-DD`. */
  readonly from: string | undefined;
  readonly to: string | undefined;
  readonly recordedByUserId: string | undefined;
}

function movementsPath(filter: MovementsFilter, limit: PageSize, cursor: string | null): string {
  const query = new URLSearchParams();
  if (filter.branchId !== undefined) query.set('branch_id', filter.branchId);
  if (filter.productId !== undefined) query.set('product_id', filter.productId);
  for (const type of filter.types) query.append('type', String(type));
  if (filter.from !== undefined) query.set('from', filter.from);
  if (filter.to !== undefined) query.set('to', filter.to);
  if (filter.recordedByUserId !== undefined) {
    query.set('recorded_by_user_id', filter.recordedByUserId);
  }
  query.set('limit', String(limit));
  if (cursor !== null) query.set('cursor', cursor);
  return `/stock-movements?${query.toString()}`;
}

/** P6.STK.03 — a page of movements, newest first, 25 at a time; a changed filter starts again. */
export function useStockMovements(
  filter: MovementsFilter,
): PagedList<StockMovement> & { readonly retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const version = useListVersion(stockKeys.movements);
  const key = JSON.stringify([
    filter.branchId,
    filter.productId,
    filter.types,
    filter.from,
    filter.to,
    filter.recordedByUserId,
    attempt,
    version,
  ]);
  const list = usePagedList<StockMovement>({
    fetchPage: ({ limit, cursor }) =>
      api<CursorPage<StockMovement>>(movementsPath(filter, limit, cursor)),
    resetKey: key,
  });
  return { ...list, retry: () => setAttempt((value) => value + 1) };
}

/** P6.STK.04 — one movement: the drawer of `/stock/movements/<id>`. */
export function useStockMovement(id: string | null) {
  return useQuery({
    queryKey: stockKeys.movement(id ?? ''),
    queryFn: () => api<StockMovement>(`/stock-movements/${id ?? ''}`),
    enabled: id !== null,
    ...LIVE,
    retry: false,
  });
}

/** P6.STK.08 — recomputes the cached quantities from the ledger; no `branch_id` = every branch the caller may. */
export function useRecomputeLevels() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: RecomputeBody) =>
      api<RecomputeResult>('/stock-levels/recompute', { method: 'POST', body }),
    onSuccess: () => invalidateStock(client),
  });
}

/** P6.STK.06 — the caller's own usages of the last 30 days, newest first. */
export function useMyUsages() {
  return useQuery({
    queryKey: stockKeys.myUsages,
    queryFn: async () => (await api<{ items: StockMovement[] }>('/me/stock-usages')).items,
    ...LIVE,
    retry: false,
  });
}

/** P6.STK.05 — "Used up": the request with the sheet's key, and the refresh after an own write. */
export function useUsageActions() {
  const client = useQueryClient();
  return {
    record: (body: UsageCreate, key: string) =>
      api<MovementResult>('/stock-usages', {
        method: 'POST',
        body,
        headers: { 'Idempotency-Key': key },
      }),
    refresh: () => invalidateStock(client),
  };
}
