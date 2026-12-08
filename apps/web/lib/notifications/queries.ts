'use client';

import {
  type UseInfiniteQueryResult,
  type UseQueryResult,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query';

import { type NotificationList, notificationListSchema, unreadCountSchema } from '@point/shared';

import { api } from '../api/client';
import { notificationKeys } from './notifications.keys';

// The bell's server state (add-notifications-inbox spec "Without the socket the bell refetches…" · design
// D12 · API-RT-02 · AD-PERF-03 · CG-UI-03 · CG-UI-07): the list (P8.NTF.01, 25 a page by `next_cursor`) and the
// unread count (P8.NTF.02). Never treated as fresh: loaded on mount, on window focus, on reconnect and every
// 5 minutes (the fallback when the socket is absent — ADR-008 "correctness does not depend on realtime"). The
// writes (read, read all, delete) come with the API of group 6 of the change.

export const NOTIFICATION_PAGE_SIZE = 25;
/** The refetch fallback: 5 minutes. */
export const NOTIFICATION_REFETCH_MS = 300_000;

const LIVE = {
  staleTime: 0,
  refetchOnMount: 'always',
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
  refetchInterval: NOTIFICATION_REFETCH_MS,
} as const;

/** `GET /v1/notifications` — one page; the first has no cursor. */
export function notificationPagePath(cursor: string | null): string {
  const query = new URLSearchParams({ limit: String(NOTIFICATION_PAGE_SIZE) });
  if (cursor !== null) query.set('cursor', cursor);
  return `/notifications?${query.toString()}`;
}

export function useNotificationList(
  enabled = true,
): UseInfiniteQueryResult<{ pages: NotificationList[] }> {
  return useInfiniteQuery({
    queryKey: notificationKeys.list,
    queryFn: async ({ pageParam }): Promise<NotificationList> =>
      // A body that is not the list (a proxy page, an old API) is a failed load, never a crash of the bell.
      notificationListSchema.parse(await api<unknown>(notificationPagePath(pageParam))),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    enabled,
    ...LIVE,
  });
}

export function useUnreadCount(enabled = true): UseQueryResult<number> {
  return useQuery({
    queryKey: notificationKeys.unreadCount,
    queryFn: async () =>
      unreadCountSchema.parse(await api<unknown>('/notifications/unread-count')).count,
    enabled,
    ...LIVE,
  });
}
