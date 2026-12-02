'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import type {
  CursorPage,
  StockTransfer,
  StockTransferWithWarnings,
  TransferCancel,
  TransferCreate,
  TransferDirection,
  TransferFlag,
  TransferItemsReplace,
  TransferListItem,
  TransferReceive,
  TransferSend,
  TransferUpdate,
} from '@point/shared';
import { type PagedList, type PageSize } from '@point/ui';

import { api } from '../api/client';
import { stockKeys } from '../stock/stock.keys';
import { transferKeys } from './transfer.keys';

// The transfer screens' server state (add-stock-transfers design D11 · AD-STATE-01 · AD-PERF-03): the list, one
// transfer and the receiver's own list are loaded again on mount and on window focus; every own write puts the
// transfer it returns into the cache and invalidates the lists (the realtime `stock.transfer_*` of part B3 does
// the same for other people's writes). A send or a receive also moves stock, so it invalidates the levels and
// the picker. No write is optimistic (CG-UI-08).

const LIVE = { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true } as const;

/** The filters of the list as P6.TRF.01 takes them. */
export interface TransfersFilter {
  /** Empty = the API default: Draft, In transit and Received. */
  readonly status: readonly number[];
  /** Absent = every branch in scope. */
  readonly branchId: string | undefined;
  readonly direction: TransferDirection;
  readonly from: string | undefined;
  readonly to: string | undefined;
  readonly flag: TransferFlag | undefined;
}

function listPath(filter: TransfersFilter, limit: PageSize, cursor: string | null): string {
  const query = new URLSearchParams();
  for (const status of filter.status) query.append('status', String(status));
  if (filter.branchId !== undefined) query.set('branch_id', filter.branchId);
  if (filter.direction !== 'any') query.set('direction', filter.direction);
  if (filter.from !== undefined) query.set('from', filter.from);
  if (filter.to !== undefined) query.set('to', filter.to);
  if (filter.flag !== undefined) query.set('flag', filter.flag);
  query.set('limit', String(limit));
  if (cursor !== null) query.set('cursor', cursor);
  return `/stock-transfers?${query.toString()}`;
}

/**
 * P6.TRF.01 — a page of transfers, 25 at a time with Previous / Next; a changed filter starts again. One
 * query per page, so the list is loaded again on focus and invalidated by key.
 */
export function useTransfers(
  filter: TransfersFilter,
): PagedList<TransferListItem> & { readonly retry: () => void } {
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
    queryKey: transferKeys.page(filter, limit, cursor),
    queryFn: () => api<CursorPage<TransferListItem>>(listPath(filter, limit, cursor)),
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

/** P6.TRF.04 — one transfer; a refusal (403 / 404) is the page's state, so it is not retried. */
export function useTransfer(id: string) {
  return useQuery({
    queryKey: transferKeys.one(id),
    queryFn: () => api<StockTransfer>(`/stock-transfers/${id}`),
    ...LIVE,
    retry: false,
  });
}

/** P6.TRF.02 — the SENT transfers the caller may receive (Today's card); no code is needed. */
export function useMyTransfers({ status }: { readonly status: readonly number[] }) {
  return useQuery({
    queryKey: transferKeys.mineBy(status),
    queryFn: async () => {
      const query = new URLSearchParams();
      for (const code of status) query.append('status', String(code));
      return (await api<{ items: TransferListItem[] }>(`/me/stock-transfers?${query.toString()}`))
        .items;
    },
    ...LIVE,
    retry: false,
  });
}

/** After an own write: the transfer it returned, and every list that may now differ. */
function useAfterWrite() {
  const client = useQueryClient();
  return async (transfer: StockTransfer, movesStock = false) => {
    client.setQueryData(transferKeys.one(transfer.id), transfer);
    await client.invalidateQueries({ queryKey: transferKeys.list });
    await client.invalidateQueries({ queryKey: transferKeys.mine });
    if (movesStock) {
      await client.invalidateQueries({ queryKey: stockKeys.levels });
      await client.invalidateQueries({ queryKey: stockKeys.pickerAll });
    }
  };
}

/** P6.TRF.03 — a new DRAFT. */
export function useCreateTransfer() {
  const after = useAfterWrite();
  return useMutation({
    mutationFn: (body: TransferCreate) =>
      api<StockTransfer>('/stock-transfers', { method: 'POST', body }),
    onSuccess: (transfer) => after(transfer),
  });
}

/** P6.TRF.05 — the header of a DRAFT. */
export function useUpdateTransfer(id: string) {
  const after = useAfterWrite();
  return useMutation({
    mutationFn: (body: TransferUpdate) =>
      api<StockTransfer>(`/stock-transfers/${id}`, { method: 'PATCH', body }),
    onSuccess: (transfer) => after(transfer),
  });
}

/** P6.TRF.06 — the lines of a DRAFT, by id. */
export function useReplaceTransferItems(id: string) {
  const after = useAfterWrite();
  return useMutation({
    mutationFn: (body: TransferItemsReplace) =>
      api<StockTransfer>(`/stock-transfers/${id}/items`, { method: 'PUT', body }),
    onSuccess: (transfer) => after(transfer),
  });
}

/** P6.TRF.07 — send: stock leaves the sending branch; the answer carries the warnings. */
export function useSendTransfer(id: string) {
  const after = useAfterWrite();
  return useMutation({
    mutationFn: (body: TransferSend) =>
      api<StockTransferWithWarnings>(`/stock-transfers/${id}/send`, { method: 'POST', body }),
    onSuccess: (transfer) => after(transfer, true),
  });
}

/** P6.TRF.08 — receive every line once. */
export function useReceiveTransfer(id: string) {
  const after = useAfterWrite();
  return useMutation({
    mutationFn: (body: TransferReceive) =>
      api<StockTransferWithWarnings>(`/stock-transfers/${id}/receive`, { method: 'POST', body }),
    onSuccess: (transfer) => after(transfer, true),
  });
}

/** P6.TRF.09 — cancel a DRAFT with a reason. */
export function useCancelTransfer(id: string) {
  const after = useAfterWrite();
  return useMutation({
    mutationFn: (body: TransferCancel) =>
      api<StockTransfer>(`/stock-transfers/${id}/cancel`, { method: 'POST', body }),
    onSuccess: (transfer) => after(transfer),
  });
}
