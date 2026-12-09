'use client';

import { type InfiniteData, useMutation, useQueryClient } from '@tanstack/react-query';

import { type NotificationList, toMmtIsoMillis } from '@point/shared';
import { useNow } from '@point/ui';

import { api } from '../api/client';
import { notificationKeys } from './notifications.keys';

// The bell's writes (add-notifications-inbox spec "Opening a notification marks it read…" · "Mark all read and
// delete work from the bell" · P8.NTF.03 – 05 · AD-PERF-04 · design D12): mark one read, mark all read, delete.
// Each updates the cache at once (AD-PERF-04 allows it for these three), puts the old cache back when the
// request fails, and loads both reads again when it settles, so the next response corrects whatever the guess
// got wrong. A change of the same user on another device arrives as an event or at the next refetch.

type ListCache = InfiniteData<NotificationList, string | null>;
interface Snapshot {
  readonly list: ListCache | undefined;
  readonly count: number | undefined;
}

const mapItems = (
  data: ListCache,
  change: (items: NotificationList['items']) => NotificationList['items'],
): ListCache => ({
  ...data,
  pages: data.pages.map((page) => ({ ...page, items: change(page.items) })),
});

export function useNotificationWrites() {
  const client = useQueryClient();
  const now = useNow();

  async function begin(): Promise<Snapshot> {
    await Promise.all([
      client.cancelQueries({ queryKey: notificationKeys.list }),
      client.cancelQueries({ queryKey: notificationKeys.unreadCount }),
    ]);
    return {
      list: client.getQueryData<ListCache>(notificationKeys.list),
      count: client.getQueryData<number>(notificationKeys.unreadCount),
    };
  }
  const restore = (snapshot: Snapshot | undefined) => {
    if (snapshot === undefined) return;
    client.setQueryData(notificationKeys.list, snapshot.list);
    client.setQueryData(notificationKeys.unreadCount, snapshot.count);
  };
  const settle = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: notificationKeys.list }),
      client.invalidateQueries({ queryKey: notificationKeys.unreadCount }),
    ]);
  const lower = (by: number) =>
    client.setQueryData<number>(notificationKeys.unreadCount, (count) =>
      count === undefined ? count : Math.max(0, count - by),
    );

  const markRead = useMutation({
    mutationFn: (id: string) => api<unknown>(`/notifications/${id}/read`, { method: 'POST' }),
    onMutate: async (id): Promise<Snapshot> => {
      const snapshot = await begin();
      const unread = snapshot.list?.pages
        .flatMap((page) => page.items)
        .some((item) => item.id === id && item.read_at === null);
      if (snapshot.list !== undefined) {
        const readAt = toMmtIsoMillis(now);
        client.setQueryData<ListCache>(
          notificationKeys.list,
          mapItems(snapshot.list, (items) =>
            items.map((item) =>
              item.id === id && item.read_at === null ? { ...item, read_at: readAt } : item,
            ),
          ),
        );
      }
      if (unread === true) lower(1);
      return snapshot;
    },
    onError: (_error, _id, snapshot) => restore(snapshot),
    onSettled: settle,
  });

  const markAllRead = useMutation({
    // "The request is sent with no body" (spec): every unread row up to now.
    mutationFn: () => api<unknown>('/notifications/read-all', { method: 'POST' }),
    onMutate: async (): Promise<Snapshot> => {
      const snapshot = await begin();
      if (snapshot.list !== undefined) {
        const readAt = toMmtIsoMillis(now);
        client.setQueryData<ListCache>(
          notificationKeys.list,
          mapItems(snapshot.list, (items) =>
            items.map((item) => (item.read_at === null ? { ...item, read_at: readAt } : item)),
          ),
        );
      }
      client.setQueryData<number>(notificationKeys.unreadCount, 0);
      return snapshot;
    },
    onError: (_error, _vars, snapshot) => restore(snapshot),
    onSettled: settle,
  });

  const remove = useMutation({
    mutationFn: (id: string) => api<unknown>(`/notifications/${id}`, { method: 'DELETE' }),
    onMutate: async (id): Promise<Snapshot> => {
      const snapshot = await begin();
      const unread = snapshot.list?.pages
        .flatMap((page) => page.items)
        .some((item) => item.id === id && item.read_at === null);
      if (snapshot.list !== undefined) {
        client.setQueryData<ListCache>(
          notificationKeys.list,
          mapItems(snapshot.list, (items) => items.filter((item) => item.id !== id)),
        );
      }
      if (unread === true) lower(1);
      return snapshot;
    },
    onError: (_error, _id, snapshot) => restore(snapshot),
    onSettled: settle,
  });

  return { markRead, markAllRead, remove };
}
