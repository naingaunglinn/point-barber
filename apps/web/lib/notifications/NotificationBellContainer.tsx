'use client';

import { useLocale, useTranslations } from 'next-intl';

import type { Locale, Notification, NotificationItem } from '@point/shared';
import { NotificationBell, useGuardedRouter } from '@point/ui';

import { useNotificationEvents } from './events';
import { useNotificationList, useUnreadCount } from './queries';
import { type Translator, renderNotification } from './render';

// The bell of the staff shell (add-notifications-inbox spec "The bell shows the unread count and the recent
// notifications of the signed-in user" · AD-NTF-01 · NT-5 · design D12): the list and the count of the queries,
// each row turned into the shared `NotificationItem` — `text` from `renderNotification`, `read` from
// `read_at`, `href` from `link_path` — and handed to `NotificationBell`. **Show older** loads the next page by
// the cursor; a failed load shows the error with Retry and the badge keeps its count. Opening an item goes to
// its link. Read, read all and delete are not offered here until their endpoints exist (group 6 of the
// change): the shared bell shows no such control without a handler.

export function NotificationBellContainer() {
  const t = useTranslations() as unknown as Translator;
  const locale: Locale = useLocale() === 'my' ? 'my' : 'en';
  const router = useGuardedRouter();
  const list = useNotificationList();
  const count = useUnreadCount();
  useNotificationEvents(locale);
  const rows: readonly Notification[] = list.data?.pages.flatMap((page) => page.items) ?? [];
  const items: NotificationItem[] = rows.map((row) => ({
    id: row.id,
    category: row.category,
    text: renderNotification(row, t, { locale }),
    created_at: row.created_at,
    read: row.read_at !== null,
    href: row.link_path,
  }));
  // The count query is the badge; until it answers, the list's own exact `unread_count` stands in for it.
  const unreadCount = count.data ?? list.data?.pages[0]?.unread_count ?? 0;
  return (
    <NotificationBell
      unreadCount={unreadCount}
      items={items}
      onOpenItem={(id) => {
        const href = rows.find((row) => row.id === id)?.link_path ?? null;
        if (href !== null) router.push(href);
      }}
      hasMore={list.hasNextPage}
      onShowOlder={() => void list.fetchNextPage()}
      error={list.isError && list.data === undefined}
      onRetry={() => void list.refetch()}
    />
  );
}
