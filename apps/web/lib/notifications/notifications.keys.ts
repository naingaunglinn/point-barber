// The query keys of the bell (CG-UI-07 · add-notifications-inbox design D12): every query and invalidation of
// lib/notifications takes its key from here.

export const notificationKeys = {
  all: ['notifications'] as const,
  list: ['notifications', 'list'] as const,
  unreadCount: ['notifications', 'unread-count'] as const,
  /** The first page fetched for the toast of one live notification. */
  toast: (id: string) => ['notifications', 'toast', id] as const,
};
