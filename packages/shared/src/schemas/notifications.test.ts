import { describe, expect, it } from 'vitest';

import { notificationListQuerySchema, notificationSchema } from './notifications.js';

// add-notifications-inbox task 1.2 — pins, against the installed Zod, the issue each rule of the list
// query produces (API-ERR-03 · design D8): the API maps an issue to `errors[]` unchanged.

const issues = (query: Record<string, unknown>) => {
  const result = notificationListQuerySchema.safeParse(query);
  return result.success
    ? []
    : result.error.issues.map((issue) => ({ path: issue.path.join('.'), code: issue.code }));
};

describe('add-notifications-inbox · notificationListQuerySchema', () => {
  it('defaults to 25 rows, all, no filter', () => {
    expect(notificationListQuerySchema.parse({})).toStrictEqual({
      limit: 25,
      unread: false,
    });
  });

  it('names the issue of each bad limit', () => {
    expect(issues({ limit: '0' })).toStrictEqual([{ path: 'limit', code: 'too_small' }]);
    expect(issues({ limit: '101' })).toStrictEqual([{ path: 'limit', code: 'too_big' }]);
    expect(issues({ limit: 'abc' })).toStrictEqual([{ path: 'limit', code: 'invalid_type' }]);
    expect(notificationListQuerySchema.parse({ limit: '100' }).limit).toBe(100);
  });

  it('takes one category or several, as numbers', () => {
    expect(notificationListQuerySchema.parse({ category: '1' }).category).toStrictEqual([1]);
    expect(notificationListQuerySchema.parse({ category: ['1', '6'] }).category).toStrictEqual([
      1, 6,
    ]);
  });

  it('refuses a category outside 1 - 6 with invalid_value on the member', () => {
    expect(issues({ category: '7' })).toStrictEqual([{ path: 'category', code: 'invalid_value' }]);
    expect(issues({ category: ['1', 'x'] })).toStrictEqual([
      { path: 'category', code: 'invalid_value' },
    ]);
  });

  it('reads unread=true and unread=false, and refuses other words', () => {
    expect(notificationListQuerySchema.parse({ unread: 'true' }).unread).toBe(true);
    expect(notificationListQuerySchema.parse({ unread: 'false' }).unread).toBe(false);
    expect(issues({ unread: 'yes' })).toHaveLength(1);
  });
});

describe('add-notifications-inbox · notificationSchema', () => {
  const row = {
    id: '0199a3f2-7c1e-7b3a-9d4e-000000000001',
    type_code: 'booking.new',
    category: 1,
    template_key: 'notification.booking.new',
    payload: { customer_name: 'Ma Su' },
    link_path: '/bookings/0199a3f2-7c1e-7b3a-9d4e-000000000002',
    entity_type: 'bookings',
    entity_id: '0199a3f2-7c1e-7b3a-9d4e-000000000002',
    branch_id: null,
    created_at: '2026-10-05T09:30:00+06:30',
    read_at: null,
  };

  it('has exactly eleven members and no text member', () => {
    expect(Object.keys(notificationSchema.shape)).toHaveLength(11);
    expect(notificationSchema.safeParse(row).success).toBe(true);
    expect(notificationSchema.safeParse({ ...row, text: 'New booking' }).success).toBe(false);
  });
});
