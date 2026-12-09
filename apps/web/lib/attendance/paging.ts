'use client';

import { useEffect, useState } from 'react';

import type { PagedList, PageSize } from '@point/ui';

// The paging of a cursor-paged attendance list (AD-LIST-01 · AD-PERF-03): 25 rows by default, "Previous" walks back
// the cursors already visited, a changed filter starts again from the first page. The page — its cursor and size —
// is part of the query key, so an invalidation of the list's prefix loads the page on screen again.

export function usePaging(filter: object) {
  const [limit, setLimit] = useState<PageSize>(25);
  const [cursors, setCursors] = useState<readonly (string | null)[]>([null]);
  const resetKey = JSON.stringify(filter);
  const [seen, setSeen] = useState(resetKey);
  useEffect(() => {
    if (seen === resetKey) return;
    setSeen(resetKey);
    setCursors([null]);
  }, [seen, resetKey]);
  const pageIndex = cursors.length - 1;
  return { limit, setLimit, cursors, setCursors, pageIndex, cursor: cursors[pageIndex] ?? null };
}

/** What `pagedList` reads of a query: the page, its state and a way to load it again. */
interface PageQuery<T> {
  readonly data: { items: T[]; next_cursor: string | null; total?: number | null } | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: unknown;
  readonly refetch: () => unknown;
}

/** The page on screen as the shared `Pagination` takes it. */
export function pagedList<T>(
  paging: ReturnType<typeof usePaging>,
  query: PageQuery<T>,
): PagedList<T> & { readonly retry: () => void } {
  const following = query.data?.next_cursor ?? null;
  return {
    items: query.data?.items ?? [],
    total: query.data?.total ?? null,
    loading: query.isPending,
    error: query.data === undefined && query.isError ? query.error : null,
    pageIndex: paging.pageIndex,
    limit: paging.limit,
    hasNext: following !== null,
    hasPrevious: paging.pageIndex > 0,
    next: () => {
      if (following !== null) paging.setCursors((stack) => [...stack, following]);
    },
    previous: () => paging.setCursors((stack) => (stack.length > 1 ? stack.slice(0, -1) : stack)),
    setLimit: (size) => {
      paging.setLimit(size);
      paging.setCursors([null]);
    },
    retry: () => void query.refetch(),
  };
}
