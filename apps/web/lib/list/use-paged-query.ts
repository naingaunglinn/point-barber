'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';

import type { CursorPage } from '@point/shared';
import type { PagedList, PageSize } from '@point/ui';

import { listKeys } from './list.keys';

// A cursor-paged list on TanStack Query (AD-LIST-05 · AD-PERF-03 · add-product-catalogue design D11): the
// same `PagedList` as `usePagedList`, so `<Pagination list>` works unchanged, but each page is one query
// keyed `[...key, { limit, cursor }]` — so an own write that invalidates the list's key, and a focus of the
// window, load the shown page again. A new `resetKey` (the filters) goes back to the first page.

export const LIVE = { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true } as const;

export interface PagedQueryOptions<T> {
  /** The list's key root, e.g. `['products', filters]`; invalidating a prefix of it reloads the list. */
  readonly queryKey: readonly unknown[];
  readonly fetchPage: (request: {
    readonly limit: PageSize;
    readonly cursor: string | null;
  }) => Promise<CursorPage<T>>;
  /** Changes when the filters change: page 1 again. */
  readonly resetKey: string;
  readonly enabled?: boolean;
}

export function usePagedQuery<T>({
  queryKey,
  fetchPage,
  resetKey,
  enabled = true,
}: PagedQueryOptions<T>): PagedList<T> & { readonly retry: () => void } {
  const [limit, setLimitState] = useState<PageSize>(25);
  const [cursors, setCursors] = useState<readonly (string | null)[]>([null]);
  const pageIndex = cursors.length - 1;
  const cursor = cursors[pageIndex] ?? null;

  const lastReset = useRef(resetKey);
  useEffect(() => {
    if (lastReset.current === resetKey) return;
    lastReset.current = resetKey;
    setCursors([null]);
  }, [resetKey]);

  const query = useQuery({
    queryKey: listKeys.page(queryKey, limit, cursor),
    queryFn: () => fetchPage({ limit, cursor }),
    placeholderData: keepPreviousData,
    retry: false,
    enabled,
    ...LIVE,
  });
  const page = query.data;
  const nextCursor = page?.next_cursor ?? null;

  return {
    items: page?.items ?? [],
    total: page?.total ?? null,
    loading: query.isPending || query.isPlaceholderData,
    error: query.error,
    pageIndex,
    limit,
    hasNext: !query.isPlaceholderData && nextCursor !== null,
    hasPrevious: pageIndex > 0,
    next: () => {
      if (nextCursor !== null) setCursors((stack) => [...stack, nextCursor]);
    },
    previous: () => setCursors((stack) => (stack.length > 1 ? stack.slice(0, -1) : stack)),
    setLimit: (size) => {
      setLimitState(size);
      setCursors([null]);
    },
    retry: () => void query.refetch(),
  };
}
