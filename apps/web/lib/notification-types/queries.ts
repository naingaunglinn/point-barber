'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  type NotificationType,
  type NotificationTypeList,
  notificationTypeListSchema,
  notificationTypeSchema,
} from '@point/shared';

import { api } from '../api/client';

// The Settings › Notification types screen's server state (add-notifications-inbox design D12 · AD-STATE-01 ·
// AD-RT-02): the list (P8.NTT.01) is never treated as fresh — loaded on mount and on window focus (Part 8 §15
// has no event for it). Each switch (P8.NTT.02) sends `expected_updated_at` and loads the list again when it
// settles; none is optimistic, because a switch the server refused must not look done (CG-UI-08).

export const notificationTypeKeys = {
  all: ['notification-types'] as const,
  list: ['notification-types', 'list'] as const,
};

const LIVE = { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true } as const;

/** Not loaded for a user the screen refuses (`enabled` false). */
export function useNotificationTypes(enabled = true) {
  return useQuery({
    queryKey: notificationTypeKeys.list,
    queryFn: async (): Promise<NotificationTypeList['items']> =>
      notificationTypeListSchema.parse(await api<unknown>('/notification-types')).items,
    ...LIVE,
    retry: false,
    enabled,
  });
}

/** P8.NTT.02 — one switch; `expected_updated_at` is the row's `updated_at` the screen last read. */
export function useSetNotificationType() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      readonly code: string;
      readonly enabled: boolean;
      readonly expected_updated_at: string;
    }): Promise<NotificationType> =>
      notificationTypeSchema.parse(
        await api<unknown>(`/notification-types/${input.code}`, {
          method: 'PATCH',
          body: { enabled: input.enabled, expected_updated_at: input.expected_updated_at },
        }),
      ),
    onSettled: () => client.invalidateQueries({ queryKey: notificationTypeKeys.all }),
  });
}
