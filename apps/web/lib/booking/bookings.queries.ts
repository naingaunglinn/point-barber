'use client';

import {
  type BookingListFilter,
  type BookingListItem,
  type BookingListPage,
  HttpStatus,
  LIST_LIMIT_DEFAULT,
  listQuerySchema,
} from '@point/shared';
import { type InfiniteData, useInfiniteQuery } from '@tanstack/react-query';

import { ApiProblem, api } from '../api/client';
import { useGrantsMe } from '../session/grants';
import { bookingKeys } from './bookings.keys';

// The bookings list as server state (P3.BKG.01 · AD-LIST-05 · owner EM8 = D · add-booking-list design D6): the
// query string of the list, one page by cursor, and the hook `useBookings` that screens outside the list — first
// of all the status dialog of add-employee-management — import to read past the first page. The walk-in LIVE
// policy: nothing is fresh (stale time 0), and the window regains focus → read again. No write is made here.

/** The members of the query string, in the one order the address and the cache key keep (D6). */
export function bookingListSearch(
  filter: BookingListFilter,
  cursor: string | null,
  limit: number,
): string {
  const query = new URLSearchParams();
  const one = (name: string, value: string | undefined): void => {
    if (value !== undefined && value !== '') query.append(name, value);
  };
  const many = (name: string, values: readonly number[] | undefined): void => {
    for (const value of values ?? []) query.append(name, String(value));
  };
  one('branch_id', filter.branch_id);
  one('employee_id', filter.employee_id);
  one('customer_id', filter.customer_id);
  many('status', filter.status);
  many('channel', filter.channel);
  many('location_type', filter.location_type);
  one('from', filter.from);
  one('to', filter.to);
  one('q', filter.q);
  one('sort', filter.sort);
  query.append('limit', String(limit));
  if (cursor !== null) query.append('cursor', cursor);
  return query.toString();
}

/** P3.BKG.01 — one page (shared by the hook and the screen's `usePagedList`). */
export function fetchBookingsPage(
  filter: BookingListFilter,
  page: { readonly cursor: string | null; readonly limit: number },
): Promise<BookingListPage> {
  return api<BookingListPage>(`/bookings?${bookingListSearch(filter, page.cursor, page.limit)}`);
}

export interface UseBookingsOptions {
  /** Default true. False = no request at all (first page, next page and refetch). */
  readonly enabled?: boolean;
  /** Rows per request — a whole number 1 – 100, default 25; outside it no request is sent and `error` names `limit`. */
  readonly limit?: number;
}

/** The members are exactly these (PR #42 review, 17/Nov/2026 — the names Dev 2's group 12b uses). */
export interface UseBookingsResult {
  /** Every item of the pages read so far, in the order of the answers; [] while nothing was read. */
  readonly items: readonly BookingListItem[];
  /** `total` of the latest page — the number of matching bookings; null before the first answer. */
  readonly total: number | null;
  /** The latest page's `next_cursor` is not null; false while nothing was read. */
  readonly hasNextPage: boolean;
  /** Reads the next page (one request with that cursor); does nothing while disabled or without a next page. */
  readonly fetchNextPage: () => Promise<void>;
  /** True only while the first page is being requested — false while disabled. */
  readonly isLoading: boolean;
  readonly isFetchingNextPage: boolean;
  /** The last request's problem, or the `limit` validation error; null otherwise. */
  readonly error: ApiProblem | null;
  /** Reads the pages again; does nothing while disabled. */
  readonly refetch: () => Promise<void>;
}

const NOTHING = async (): Promise<void> => {};

/** The endpoint's own 400 answer for a `limit` outside 1 – 100, without a request (the rule is the shared schema's). */
function limitProblem(limit: number): ApiProblem | null {
  const result = listQuerySchema.shape.limit.safeParse(limit);
  if (result.success) return null;
  const [issue] = result.error.issues;
  const params =
    issue?.code === 'too_small'
      ? { minimum: Number(issue.minimum) }
      : issue?.code === 'too_big'
        ? { maximum: Number(issue.maximum) }
        : undefined;
  return new ApiProblem(
    400,
    {
      title: '',
      status: HttpStatus.BAD_REQUEST,
      code: 'validation',
      errors: [
        {
          field: 'limit',
          code: issue?.code ?? 'invalid_type',
          ...(params === undefined ? {} : { params }),
        },
      ],
      request_id: '',
    },
    undefined,
  );
}

type Pages = InfiniteData<BookingListPage, string | null>;

/**
 * P3.BKG.01 for a screen outside the list: the first page, then more on `fetchNextPage`. It sends no request while
 * `enabled` is false, the caller holds no `booking.*` code or `limit` is outside 1 – 100 — then it returns the
 * idle value (`items = []`, `total = null`, `isLoading = false`), so no member stays "pending". A new filter
 * starts from the first page (its own key).
 */
export function useBookings(
  filter: BookingListFilter,
  options: UseBookingsOptions = {},
): UseBookingsResult {
  const limit = options.limit ?? LIST_LIMIT_DEFAULT;
  // What the API's `@CanView('booking')` accepts: any `booking.*` code, at any branch.
  const holdsCode = useGrantsMe().grants.some((grant) => grant.code.startsWith('booking.'));
  const limitError = limitProblem(limit);
  const active = options.enabled !== false && holdsCode && limitError === null;
  const query = useInfiniteQuery<
    BookingListPage,
    ApiProblem,
    Pages,
    readonly unknown[],
    string | null
  >({
    queryKey: bookingKeys.list(filter, limit),
    queryFn: ({ pageParam }) => fetchBookingsPage(filter, { cursor: pageParam, limit }),
    initialPageParam: null,
    getNextPageParam: (page) => page.next_cursor,
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
    enabled: active,
  });
  if (!active) {
    return {
      items: [],
      total: null,
      hasNextPage: false,
      isLoading: false,
      isFetchingNextPage: false,
      error: limitError,
      fetchNextPage: NOTHING,
      refetch: NOTHING,
    };
  }
  const pages = query.data?.pages ?? [];
  return {
    items: pages.flatMap((page) => page.items),
    total: pages.at(-1)?.total ?? null,
    hasNextPage: query.hasNextPage,
    isLoading: query.isLoading,
    isFetchingNextPage: query.isFetchingNextPage,
    error: query.error,
    fetchNextPage: async () => {
      if (query.hasNextPage && !query.isFetchingNextPage) await query.fetchNextPage();
    },
    refetch: async () => {
      await query.refetch();
    },
  };
}
