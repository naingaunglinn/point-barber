'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';

import { type Locale, type MeResponse, type NotificationList } from '@point/shared';
import { toast } from '@point/ui';

import { api } from '../api/client';
import { cutoffOf } from '../leave/format';
import type { RealtimeMap } from '../realtime/hub';
import { useRealtime } from '../realtime/use-realtime';
import { ME_QUERY_KEY } from '../session/use-me';
import { type Translator, renderNotification } from './render';
import { notificationKeys } from './notifications.keys';
import { notificationPagePath } from './queries';

// The live side of the bell (add-notifications-inbox spec "Without the socket the bell refetches; with it the
// events refresh the bell" and "A toast shows only for a live notification of a type that asks for it" ·
// API-RT-02 · ADR-008 · AD-NTF-03 · AD-TOAST-01 · design D11 · D12), through the page's one realtime hub
// (`useRealtime`, add-realtime-gateway): `notification.created`, `.updated` and `.read_all` invalidate the
// list and the count. A created event with `toast` true also fetches the first page and shows one toast with
// the text of the row whose id is `notification_id`. A row found by a refetch has no event, so it never toasts.
// Without a realtime provider `useRealtime` does nothing and the bell keeps to its refetch rules.

const REFRESH = [notificationKeys.list, notificationKeys.unreadCount] as const;

const textOf = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

export function useNotificationEvents(locale: Locale): void {
  const client = useQueryClient();
  const t = useTranslations() as unknown as Translator;
  const refresh = { keys: () => REFRESH };
  const map: RealtimeMap = {
    events: {
      'notification.created': {
        ...refresh,
        on: (envelope) => {
          if (envelope.data['toast'] !== true) return;
          const id = textOf(envelope.data['notification_id']);
          if (id === undefined) return;
          void client
            .fetchQuery({
              queryKey: notificationKeys.toast(id),
              queryFn: () => api<NotificationList>(notificationPagePath(null)),
              staleTime: 0,
            })
            .then((page) => {
              const row = page.items.find((item) => item.id === id);
              // The cut-off is read from the `/me` the session layer already holds (no request of its own).
              const halfDayCutoff = cutoffOf(client.getQueryData<MeResponse>(ME_QUERY_KEY));
              if (row !== undefined) {
                toast.success(renderNotification(row, t, { locale, halfDayCutoff }));
              }
            })
            // The refetch of the bell shows the row anyway; a failed fetch just shows no toast.
            .catch(() => undefined);
        },
      },
      'notification.updated': refresh,
      'notification.read_all': refresh,
    },
    safetyNet: REFRESH,
  };
  useRealtime(map);
}
