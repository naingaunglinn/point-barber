'use client';

import { useInfiniteQuery, useQuery } from '@tanstack/react-query';

import {
  HttpStatus,
  type ReceiptListPageDto,
  type ReceiptLookupDto,
  type ReceiptViewDto,
} from '@point/shared';

import { ApiProblem, api, apiBlob } from '../api/client';
import { type ReceiptKind, receiptKeys } from './receipts.keys';

// The server state of Sales › Receipts (P4.RCP.01 – 04 · add-receipts-list-lookup design D4 / RL5): the day's
// list as pages of 25 (never treated as fresh — the walk-in policy, a sale finished a minute ago must show),
// the lookup by number, and the receipt of a sale or refund as JSON and as the stored PDF. The receipt pages
// read only the two receipt endpoints, never `GET /v1/sales/{id}` (a colleague has no `sale.view`).

const LIVE = {
  staleTime: 0,
  refetchOnMount: 'always',
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
} as const;

/** The page size of the list (API-DATA-08 default). */
export const RECEIPT_PAGE_SIZE = 25;

/** P4.RCP.04 — the receipts of a branch and business date, newest first. */
export function useReceiptList(branchId: string | undefined, date: string) {
  return useInfiniteQuery({
    queryKey: receiptKeys.list(branchId, date),
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({
        branch_id: branchId ?? '',
        date,
        limit: String(RECEIPT_PAGE_SIZE),
      });
      if (pageParam !== null) query.set('cursor', pageParam);
      return api<ReceiptListPageDto>(`/receipts?${query.toString()}`);
    },
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
    enabled: branchId !== undefined,
    ...LIVE,
    retry: false,
  });
}

/** P4.RCP.03 — the receipt with this number; null when there is none at the caller's branches (404). */
export async function lookupReceipt(number: string): Promise<ReceiptLookupDto | null> {
  try {
    return await api<ReceiptLookupDto>(`/receipts/lookup?number=${encodeURIComponent(number)}`);
  } catch (error) {
    if (error instanceof ApiProblem && error.status === HttpStatus.NOT_FOUND) return null;
    throw error;
  }
}

const pathOf = (kind: ReceiptKind, id: string): string =>
  `/${kind === 'sale' ? 'sales' : 'refunds'}/${id}/receipt`;

/** P4.RCP.01 / .02 `format=json` — the on-screen receipt of a sale or refund. */
export function useReceiptPage(kind: ReceiptKind, id: string) {
  return useQuery({
    queryKey: receiptKeys.page(kind, id),
    queryFn: () => api<ReceiptViewDto>(`${pathOf(kind, id)}?format=json`),
    ...LIVE,
    retry: false,
  });
}

/** P4.RCP.01 / .02 `format=pdf` — the stored file, loaded with the screen so the tap can share it at once. */
export function useReceiptPagePdf(kind: ReceiptKind, id: string) {
  return useQuery({
    queryKey: receiptKeys.pdf(kind, id),
    queryFn: () => apiBlob(`${pathOf(kind, id)}?format=pdf`),
    staleTime: Infinity,
    retry: false,
  });
}
