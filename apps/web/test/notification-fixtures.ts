import {
  type Notification,
  NotificationCategory,
  type NotificationList,
  notificationListSchema,
  notificationSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

// add-notifications-inbox group 8 — the rows of Ko Aung's bell (spec-fixtures §12.3, Monday 05/Oct/2026 10:42):
// a row is parsed with the strict response schema, so a test never feeds the bell a shape the API cannot send.
// The templates are the ones installed today (`login.new_device`, `leave.requested`, `stock.low`).

const ROW = '0199a3f2-0000-7000-a000-';
export const rowId = (n: number): string => `${ROW}${String(n).padStart(12, '0')}`;

export const AUNG_B3 = FIXTURE_IDS.branches.B3;

export function notificationOf(n: number, overrides: Partial<Notification> = {}): Notification {
  return notificationSchema.parse({
    id: rowId(n),
    type_code: 'login.new_device',
    category: NotificationCategory.SECURITY,
    template_key: 'notification.login.new_device',
    payload: { device_label: 'Windows · Chrome', at: '2026-10-04T17:30:00+06:30' },
    link_path: null,
    entity_type: null,
    entity_id: null,
    branch_id: null,
    created_at: '2026-10-04T17:30:00+06:30',
    read_at: null,
    ...overrides,
  });
}

/** The three rows of Ko Aung: two today (10:37 and 09:30) and the 04/Oct sign-in. */
export const AUNG_ROWS: readonly Notification[] = [
  notificationOf(1, {
    type_code: 'stock.low',
    category: NotificationCategory.STOCK,
    template_key: 'notification.stock.low',
    payload: { quantity_on_hand: 2, threshold: 5 },
    link_path: '/stock',
    created_at: '2026-10-05T10:37:00+06:30',
  }),
  notificationOf(2, {
    type_code: 'leave.requested',
    category: NotificationCategory.STAFF,
    template_key: 'notification.leave.requested',
    payload: { employee: 'Ko Min', dates: '08/Oct/2026' },
    link_path: '/team/leave',
    created_at: '2026-10-05T09:30:00+06:30',
  }),
  notificationOf(3),
];

export function pageOf(
  items: readonly Notification[],
  { next = null, unread = items.length }: { next?: string | null; unread?: number } = {},
): NotificationList {
  return notificationListSchema.parse({
    items,
    next_cursor: next,
    total: null,
    unread_count: unread,
  });
}

/** 56 rows, newest first, 08:00 + k minutes on 05/Oct (the spec's "fiftySixRows"). */
export function fiftySixRows(): Notification[] {
  return Array.from({ length: 56 }, (_, k) => {
    const minute = 55 - k;
    return notificationOf(100 + k, {
      created_at: `2026-10-05T${String(8 + Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}:00+06:30`,
    });
  });
}
