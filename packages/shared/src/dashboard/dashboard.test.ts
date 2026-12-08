import { describe, expect, it } from 'vitest';

import {
  APPROVAL_TYPE_KEYS,
  DASHBOARD_CARD_KEYS,
  DASHBOARD_TILE_KEYS,
  approvalCountsSchema,
  dashboardAttentionSchema,
  dashboardAttentionQuerySchema,
  dashboardMeQuerySchema,
  dashboardOverviewQuerySchema,
  dashboardOverviewSchema,
  myDashboardSchema,
  orderIndex,
} from './index.js';

// add-dashboards task 1.1 — the keys in their fixed orders, the queries and the response schemas
// (P8.DSH.01 – 04 · P8-RULE-16 · D1 · D2 · DS6 ★ · DS8 ★).
const B3 = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const AT = '2026-10-05T16:00:00+06:30';

describe('the key lists', () => {
  it('hold 13 tiles, 17 cards and 6 approval types, each once', () => {
    expect(DASHBOARD_TILE_KEYS).toHaveLength(13);
    expect(DASHBOARD_CARD_KEYS).toHaveLength(17);
    expect(APPROVAL_TYPE_KEYS).toHaveLength(6);
    for (const list of [DASHBOARD_TILE_KEYS, DASHBOARD_CARD_KEYS, APPROVAL_TYPE_KEYS]) {
      expect(new Set(list).size).toBe(list.length);
    }
  });

  it('start and end where the P8-RULE-16 table and AD-DSH-04 do', () => {
    expect(DASHBOARD_TILE_KEYS[0]).toBe('revenue_today');
    expect(DASHBOARD_TILE_KEYS[12]).toBe('net_profit_month');
    expect(DASHBOARD_CARD_KEYS.slice(0, 2)).toStrictEqual([
      'open_visits',
      'discount_requests_pending',
    ]);
    expect(DASHBOARD_CARD_KEYS.slice(-2)).toStrictEqual(['jobs_failing', 'backups']);
  });

  it('orderIndex puts a key outside the order last', () => {
    expect(orderIndex(DASHBOARD_TILE_KEYS, 'revenue_month')).toBe(1);
    expect(orderIndex(DASHBOARD_TILE_KEYS, 'nope')).toBe(13);
  });
});

describe('the queries', () => {
  it('take no member at all', () => {
    expect(dashboardOverviewQuerySchema.parse({})).toStrictEqual({});
    expect(dashboardAttentionQuerySchema.parse({})).toStrictEqual({});
    expect(dashboardMeQuerySchema.parse({})).toStrictEqual({});
  });

  it('take a branch id and a calendar date, and strip an unknown member', () => {
    expect(
      dashboardOverviewQuerySchema.parse({ branch_id: B3, date: '2026-10-05', other: 1 }),
    ).toStrictEqual({ branch_id: B3, date: '2026-10-05' });
  });

  it('refuse 2026-02-30, a month 13 and a non-uuid branch, each on its own field', () => {
    const field = (query: object): string | undefined =>
      dashboardOverviewQuerySchema.safeParse(query).error?.issues[0]?.path[0]?.toString();
    expect(field({ date: '2026-02-30' })).toBe('date');
    expect(field({ date: '2026-13-01' })).toBe('date');
    expect(field({ branch_id: 'B3' })).toBe('branch_id');
    expect(dashboardMeQuerySchema.safeParse({ date: '5/10/2026' }).success).toBe(false);
  });

  it('accept 29/Feb of a leap year only', () => {
    expect(dashboardMeQuerySchema.safeParse({ date: '2028-02-29' }).success).toBe(true);
    expect(dashboardMeQuerySchema.safeParse({ date: '2026-02-29' }).success).toBe(false);
  });
});

describe('the responses', () => {
  it('parse an overview with a scalar, an object and an array tile', () => {
    const comparison = {
      previous_value: 14000,
      change_percent: 50,
      previous_from: '2026-10-04',
      previous_to: '2026-10-04',
    };
    const tile = (key: string, value: unknown, unit = 'money') => ({
      key,
      report_key: 'sales',
      value,
      unit,
      comparison: null,
      as_of: AT,
      link: { report_key: 'sales', query: { from: '2026-10-05', to: '2026-10-05' } },
    });
    const parsed = dashboardOverviewSchema.parse({
      scope: { branch_id: null, branch_ids: [B3] },
      date: '2026-10-05',
      tiles: [
        { ...tile('revenue_today', 21000), comparison },
        tile('bookings_today', { bookings_count: 3 }, 'count'),
        tile('branch_comparison_month', [{ branch_id: B3, net_sales_amount: 35000 }]),
      ],
      generated_at: AT,
    });
    expect(parsed.tiles[0]?.comparison?.change_percent).toBe(50);
  });

  it('refuse a tile key outside the fixed set', () => {
    expect(
      dashboardOverviewSchema.safeParse({
        scope: { branch_id: null, branch_ids: [] },
        date: '2026-10-05',
        tiles: [
          {
            key: 'revenue_week',
            report_key: 'sales',
            value: 1,
            unit: 'money',
            comparison: null,
            as_of: AT,
            link: { report_key: 'sales', query: {} },
          },
        ],
        generated_at: AT,
      }).success,
    ).toBe(false);
  });

  it('parse a card with and without an amount, and the counts of two types', () => {
    expect(
      dashboardAttentionSchema.parse({
        items: [
          { key: 'leave_pending', count: 3, link: { path: '/approvals', query: { tab: 'leave' } } },
          {
            key: 'must_return_outstanding',
            count: 1,
            amount: 40000,
            link: { path: '/x', query: {} },
          },
        ],
        generated_at: AT,
      }).items,
    ).toHaveLength(2);
    expect(
      approvalCountsSchema.parse({
        total: 3,
        items: [
          { type: 'leave', count: 2, link: { path: '/approvals', query: { tab: 'leave' } } },
          { type: 'discount_requests', count: 1, link: { path: '/approvals', query: {} } },
        ],
      }).total,
    ).toBe(3);
  });

  it('parse a barber My day with earnings off, and refuse more than 5 upcoming bookings', () => {
    const base = {
      date: '2026-10-05',
      branch_id: B3,
      shifts_today: [],
      upcoming_bookings: [],
      completed_today_count: 1,
      unread_notifications: 0,
      pending: { leave_requests: 1, discount_requests: 0 },
      earnings_visible: false,
      earnings: null,
      generated_at: AT,
    };
    expect(myDashboardSchema.parse(base).earnings).toBeNull();
    expect(
      myDashboardSchema.safeParse({ ...base, upcoming_bookings: [{}, {}, {}, {}, {}, {}] }).success,
    ).toBe(false);
  });
});
