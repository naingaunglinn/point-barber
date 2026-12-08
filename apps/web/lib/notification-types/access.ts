'use client';

import { useCan } from '../session/grants';

// add-notifications-inbox — who reaches what on Settings › Notification types (spec "Settings › Notification
// types lets an admin switch types on and off" · AD-PERM-02 · AD-PERM-03 · API-PERM-03 · design D12): a company
// master, so the switch needs `notification.update` at company scope; any `notification.*` code, at any scope,
// opens the screen read-only. The screen never shows a control the API refuses; the API checks every request.

export const NOTIFICATION_TYPE_CODES = ['notification.view', 'notification.update'] as const;

export interface NotificationTypeAccess {
  /** Any `notification.*` code at any scope (`notification.view⁺`): the menu item and the list. */
  readonly any: boolean;
  /** `notification.update` at company scope: the switches. */
  readonly update: boolean;
}

export function useHasNotificationTypeCode(): boolean {
  const can = useCan();
  return NOTIFICATION_TYPE_CODES.some((code) => can(code));
}

export function useNotificationTypeAccess(): NotificationTypeAccess {
  const can = useCan();
  return {
    any: NOTIFICATION_TYPE_CODES.some((code) => can(code)),
    update: can('notification.update', { level: 'company' }),
  };
}
