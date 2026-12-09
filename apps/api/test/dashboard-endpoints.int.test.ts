import { ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  type DashboardRange,
  DashboardRegistry,
  type DashboardTileEntry,
  type TileValue,
} from '../src/modules/platform/index.js';
import { assignRole } from './helpers/roles.js';
import { cookieOf, createPerson, testCompany } from './helpers/people.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { FixedClock } from './helpers/test-app.js';

// add-dashboards tasks 1.4 and 1.5 — the four endpoints on test entries (P8.DSH.01 – 04 · P8-RULE-16 · design D1 ·
// D3 · D4): open to staff, tiles and cards in order, absent when ungated or unregistered, scope, the date rules, one
// read-only snapshot, the approval counts and My day with no earnings section. Monday 05/Oct/2026 4:00 PM MMT.
// The figures are the builder rows of the spec preamble: B3 21,000 today and 14,000 on 04/Oct, 35,000 and 28,000
// for the month; B1 6,000 today, nothing on 04/Oct.
const { B1, B2, B3 } = FIXTURE_IDS.branches;
const NOW = new Date('2026-10-05T16:00:00+06:30');
const ZIN = 'E001';
const HNIN = 'E002';
const ZAW = 'E003';
const AUNG = 'E004';
let clock: FixedClock;
let t: SeededApp;

const TODAY: Record<string, number> = { [B3]: 21_000, [B1]: 6_000, [B2]: 0 };
const YESTERDAY: Record<string, number> = { [B3]: 14_000, [B1]: 0, [B2]: 0 };
const MONTH: Record<string, number> = { [B3]: 35_000, [B1]: 6_000, [B2]: 0 };
const LAST_MONTH: Record<string, number> = { [B3]: 28_000, [B1]: 0, [B2]: 0 };
const sum = (by: Record<string, number>, ids: readonly string[]): number =>
  ids.reduce((total, id) => total + (by[id] ?? 0), 0);

const revenue = (
  key: 'revenue_today' | 'revenue_month',
  period: 'today' | 'month',
  now: Record<string, number>,
  before: Record<string, number>,
): DashboardTileEntry => ({
  key,
  report_key: 'sales',
  unit: 'money',
  gate: { code: 'report_sales.view', company: false },
  period,
  compare: true,
  compute: (_ctx, ids: readonly string[], range: DashboardRange): Promise<TileValue> =>
    Promise.resolve(
      sum(range.from === '2026-10-04' || range.from === '2026-09-01' ? before : now, ids),
    ),
});

beforeAll(async () => {
  clock = new FixedClock(new Date('2026-09-20T10:00:00+06:30'));
  t = await seededApp(clock);
  clock.set(NOW);
  const registry = t.app.get(DashboardRegistry);
  // The suppliers on main register their own entries at module start; this file tests the endpoints against known
  // figures, so it empties the registry first (test set-up only — each supplier has its own test).
  const stores = registry as unknown as Record<
    'tileEntries' | 'cardEntries' | 'approvalEntries',
    Map<string, unknown>
  >;
  for (const store of Object.values(stores)) store.clear();
  // Registered out of order on purpose: the answers come back in the fixed orders.
  registry.registerTile(revenue('revenue_month', 'month', MONTH, LAST_MONTH));
  registry.registerTile(revenue('revenue_today', 'today', TODAY, YESTERDAY));
  registry.registerTile({
    key: 'branch_comparison_month',
    report_key: 'sales',
    unit: 'money',
    gate: { code: 'report_sales.view', company: false },
    period: 'month',
    compare: false,
    minBranches: 2,
    compute: (_ctx, ids) =>
      Promise.resolve(
        ids
          .map((id) => ({ branch_id: id, net_sales_amount: MONTH[id] ?? 0 }))
          .sort((a, b) => (a.net_sales_amount < b.net_sales_amount ? 1 : -1)),
      ),
  });
  registry.registerTile({
    key: 'low_stock_count',
    report_key: 'stock',
    unit: 'count',
    gate: { code: 'report_stock.view', company: false },
    period: 'now',
    compare: false,
    compute: (ctx) =>
      ctx.tx.$queryRaw<
        { ro: string; iso: string }[]
      >`SELECT current_setting('transaction_read_only') AS ro, current_setting('transaction_isolation') AS iso`.then(
        ([row]) => (row?.ro === 'on' && row.iso === 'repeatable read' ? 1 : 0),
      ),
  });
  const cards: Record<string, Record<string, number>> = {
    leave_pending: { [B3]: 3, [B1]: 1, [B2]: 0 },
    transfers_in_transit: { [B3]: 0, [B1]: 0, [B2]: 0 },
  };
  registry.registerCard({
    key: 'transfers_in_transit',
    gate: { module: 'transfer', company: false },
    count: (_ctx, ids) => Promise.resolve(sum(cards.transfers_in_transit ?? {}, ids)),
    link: (branch) => ({
      path: '/inventory/transfers',
      query: { flag: 'in_transit', ...(branch ? { branch } : {}) },
    }),
  });
  registry.registerCard({
    key: 'leave_pending',
    gate: { code: 'leave.approve', company: false },
    count: (_ctx, ids) => Promise.resolve(sum(cards.leave_pending ?? {}, ids)),
    link: () => ({ path: '/approvals', query: { tab: 'leave' } }),
  });
  registry.registerCard({
    key: 'must_return_outstanding',
    gate: { module: 'cashout', company: false },
    count: (_ctx, ids) => Promise.resolve(ids.length),
    amount: (_ctx, ids) => Promise.resolve(ids.length * 40_000),
    link: () => ({ path: '/finance/cash-outs', query: {} }),
  });
  registry.registerCard({
    key: 'payroll_unpaid',
    gate: { code: 'payroll.view', company: true },
    count: () => Promise.resolve(2),
    link: () => ({ path: '/finance/payroll-runs', query: {} }),
  });
  registry.registerApproval({
    type: 'leave',
    gate: { code: 'leave.approve', company: false },
    countDecidable: (ctx) => Promise.resolve(ctx.userId === '' ? 0 : 2),
    link: { path: '/approvals', query: { tab: 'leave' } },
  });
  registry.registerApproval({
    type: 'discount_requests',
    gate: { code: 'discount.approve', company: false },
    countDecidable: () => Promise.resolve(1),
    link: { path: '/approvals', query: { tab: 'discount' } },
  });
}, 90_000);
afterAll(() => t.close());

const get = async (person: string, path: string) => {
  const { cookie } = await t.signIn(person as 'E001');
  return t.http.get(`/api${path}`).set('Cookie', cookie);
};
const keysOf = (res: { body: { tiles: { key: string }[] } }): string[] =>
  res.body.tiles.map((tile) => tile.key);

describe('dashboard · The overview is open to every staff member and lists only the tiles the caller may see', () => {
  it('Scenario: A barber gets no tile', async () => {
    const res = await get(AUNG, '/v1/dashboard/overview');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ tiles: [], date: '2026-10-05' });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('Scenario: The manager’s tiles, in table order, without the branch comparison', async () => {
    const res = await get(HNIN, '/v1/dashboard/overview');
    expect(res.status).toBe(200);
    expect(keysOf(res)).toStrictEqual(['revenue_today', 'revenue_month', 'low_stock_count']);
    expect(res.body.scope).toStrictEqual({ branch_id: null, branch_ids: [B3] });
  });

  it('a caller with no session is refused', async () => {
    expect((await t.http.get('/api/v1/dashboard/overview')).status).toBe(401);
  });
});

describe('dashboard · A tile covers the branches its own code reaches', () => {
  it('Scenario: All branches for the admin — 21,000 + 6,000', async () => {
    const res = await get(ZIN, '/v1/dashboard/overview');
    const tile = res.body.tiles.find((item: { key: string }) => item.key === 'revenue_today');
    expect(tile.value).toBe(27_000);
    expect(res.body.scope.branch_ids).toStrictEqual([B1, B2, B3]);
    expect(keysOf(res)).toContain('branch_comparison_month');
    const comparison = res.body.tiles.find(
      (item: { key: string }) => item.key === 'branch_comparison_month',
    );
    expect(comparison.value[0]).toMatchObject({ branch_id: B3, net_sales_amount: 35_000 });
  });

  it('Scenario: A branch outside the grant — 200 with no tile', async () => {
    const res = await get(HNIN, `/v1/dashboard/overview?branch_id=${B1}`);
    expect(res.status).toBe(200);
    expect(res.body.tiles).toStrictEqual([]);
  });

  it('a branch of the grant narrows the answer and the link carries it', async () => {
    const res = await get(HNIN, `/v1/dashboard/overview?branch_id=${B3}`);
    const tile = res.body.tiles.find((item: { key: string }) => item.key === 'revenue_today');
    expect(tile).toMatchObject({
      value: 21_000,
      unit: 'money',
      report_key: 'sales',
      link: {
        report_key: 'sales',
        query: { from: '2026-10-05', to: '2026-10-05', branch_id: [B3] },
      },
    });
    expect(res.body.scope).toStrictEqual({ branch_id: B3, branch_ids: [B3] });
    expect(res.body.tiles.map((item: { key: string }) => item.key)).not.toContain(
      'branch_comparison_month',
    );
  });
});

describe('dashboard · A tile is shown only once the change that supplies its data is on main', () => {
  it('Scenario: bookings_today and the tiles with no registered supplier are absent for everyone', async () => {
    const res = await get(ZIN, '/v1/dashboard/overview');
    for (const key of [
      'bookings_today',
      'attendance_today',
      'expenses_month',
      'net_profit_month',
    ]) {
      expect(keysOf(res)).not.toContain(key);
    }
    expect(keysOf(res)).toStrictEqual([
      'revenue_today',
      'revenue_month',
      'branch_comparison_month',
      'low_stock_count',
    ]);
  });
});

describe('dashboard · Comparisons use the previous day and the same days of the previous month', () => {
  it('Scenario: Revenue today against yesterday — (21,000 − 14,000) ÷ 14,000 × 100 = 50', async () => {
    const res = await get(HNIN, `/v1/dashboard/overview?branch_id=${B3}`);
    const tile = res.body.tiles.find((item: { key: string }) => item.key === 'revenue_today');
    expect(tile.comparison).toStrictEqual({
      previous_value: 14_000,
      change_percent: 50,
      previous_from: '2026-10-04',
      previous_to: '2026-10-04',
    });
  });

  it('Scenario: Month against the same days of September — (35,000 − 28,000) ÷ 28,000 × 100 = 25', async () => {
    const res = await get(HNIN, `/v1/dashboard/overview?branch_id=${B3}`);
    const tile = res.body.tiles.find((item: { key: string }) => item.key === 'revenue_month');
    expect(tile.comparison).toStrictEqual({
      previous_value: 28_000,
      change_percent: 25,
      previous_from: '2026-09-01',
      previous_to: '2026-09-05',
    });
  });

  it('Scenario: Nothing to compare with — a previous value of 0 gives change_percent null', async () => {
    const res = await get(ZAW, '/v1/dashboard/overview');
    const tile = res.body.tiles.find((item: { key: string }) => item.key === 'revenue_today');
    expect(tile.value).toBe(6_000);
    expect(tile.comparison).toMatchObject({ previous_value: 0, change_percent: null });
  });

  it('a snapshot tile and a tile with compare off have no comparison', async () => {
    const res = await get(ZIN, '/v1/dashboard/overview');
    const byKey = Object.fromEntries(
      res.body.tiles.map((item: { key: string; comparison: unknown }) => [
        item.key,
        item.comparison,
      ]),
    );
    expect(byKey.low_stock_count).toBeNull();
    expect(byKey.branch_comparison_month).toBeNull();
  });

  it('Scenario: The 31st against a 30-day month ends the previous range on 30/Sep', async () => {
    clock.set(new Date('2026-10-31T10:00:00+06:30'));
    try {
      const res = await get(ZIN, '/v1/dashboard/overview?date=2026-10-31');
      const tile = res.body.tiles.find((item: { key: string }) => item.key === 'revenue_month');
      expect(tile.comparison).toMatchObject({
        previous_from: '2026-09-01',
        previous_to: '2026-09-30',
      });
    } finally {
      clock.set(NOW);
    }
  });
});

describe('dashboard · The date follows the report rules', () => {
  it('Scenario: Tomorrow — 422 date_in_future', async () => {
    const res = await get(ZIN, '/v1/dashboard/overview?date=2026-10-06');
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('date_in_future');
  });

  it('Scenario: Not a date — 400 validation on the field date', async () => {
    const res = await get(ZIN, '/v1/dashboard/overview?date=2026-02-30');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation' });
    expect(res.body.errors[0].field).toBe('date');
  });

  it('a past date is the day of its own', async () => {
    const res = await get(ZIN, '/v1/dashboard/overview?date=2026-10-04');
    expect(res.body.date).toBe('2026-10-04');
  });
});

describe('dashboard · Reading runs in one read-only snapshot and writes nothing', () => {
  it('the snapshot tile saw transaction_read_only on and REPEATABLE READ', async () => {
    const res = await get(ZIN, '/v1/dashboard/overview');
    const tile = res.body.tiles.find((item: { key: string }) => item.key === 'low_stock_count');
    expect(tile.value).toBe(1);
  });

  it('the four endpoints write no audit row', async () => {
    const before = await t.prisma.audit_events.count();
    for (const path of [
      '/v1/dashboard/overview',
      '/v1/dashboard/attention',
      '/v1/dashboard/me',
      '/v1/approvals/counts',
    ]) {
      expect((await get(ZIN, path)).status).toBe(200);
    }
    expect(await t.prisma.audit_events.count()).toBe(before);
  });
});

describe('dashboard · Needs attention lists the cards of the caller’s codes, counted in their branches', () => {
  const items = (res: { body: { items: { key: string; count: number }[] } }) =>
    res.body.items.map((item) => [item.key, item.count]);

  it('Scenario: Leave waiting at B3 — the manager counts 3 and the card links to its tab', async () => {
    const res = await get(HNIN, '/v1/dashboard/attention');
    expect(res.status).toBe(200);
    const leave = res.body.items.find((item: { key: string }) => item.key === 'leave_pending');
    expect(leave).toMatchObject({
      count: 3,
      link: { path: '/approvals', query: { tab: 'leave' } },
    });
  });

  it('Scenario: The admin counts every branch — 3 + 1, in AD-DSH-04 order with count 0 included', async () => {
    const res = await get(ZIN, '/v1/dashboard/attention');
    expect(items(res).filter(([key]) => key !== 'payroll_unpaid')).toStrictEqual([
      ['leave_pending', 4],
      ['transfers_in_transit', 0],
      ['must_return_outstanding', 3],
    ]);
  });

  it('Scenario: A barber has no card', async () => {
    const res = await get(AUNG, '/v1/dashboard/attention');
    expect(res.status).toBe(200);
    expect(res.body.items).toStrictEqual([]);
  });

  it('a branch outside the grant leaves the card out; a branch of it narrows the count', async () => {
    expect((await get(HNIN, `/v1/dashboard/attention?branch_id=${B1}`)).body.items).toStrictEqual(
      [],
    );
    const own = await get(ZIN, `/v1/dashboard/attention?branch_id=${B1}`);
    expect(own.body.items.find((item: { key: string }) => item.key === 'leave_pending').count).toBe(
      1,
    );
  });

  it('the must-return card carries an amount, the others do not', async () => {
    const res = await get(HNIN, '/v1/dashboard/attention');
    const card = res.body.items.find(
      (item: { key: string }) => item.key === 'must_return_outstanding',
    );
    expect(card.amount).toBe(40_000);
    const leave = res.body.items.find((item: { key: string }) => item.key === 'leave_pending');
    expect('amount' in leave).toBe(false);
  });

  it('Scenario: No pay card at branch scope — payroll.view through B3 only shows no payroll_unpaid', async () => {
    const company = await testCompany(t.prisma);
    const person = await createPerson(t.prisma, company);
    await assignRole(t.prisma, {
      name: 'Pay at B3',
      employeeId: person.employeeId,
      codes: ['payroll.view'],
      scope: ScopeType.BRANCHES,
      branchIds: [B3],
    });
    const res = await t.http
      .get('/api/v1/dashboard/attention')
      .set('Cookie', cookieOf(person.token));
    expect(res.status).toBe(200);
    expect(res.body.items).toStrictEqual([]);
    const admin = await get(ZIN, '/v1/dashboard/attention');
    expect(admin.body.items.map((item: { key: string }) => item.key)).toContain('payroll_unpaid');
  });
});

describe('dashboard · Approval counts give what the caller may decide', () => {
  it('Scenario: Ma Hnin’s counts — leave 2 and discount requests 1, total 3', async () => {
    const res = await get(HNIN, '/v1/approvals/counts');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 3 });
    expect(
      res.body.items.map((item: { type: string; count: number }) => [item.type, item.count]),
    ).toStrictEqual([
      ['discount_requests', 1],
      ['leave', 2],
    ]);
    expect(res.body.items[1].link).toStrictEqual({ path: '/approvals', query: { tab: 'leave' } });
  });

  it('Scenario: No code, no item — Ko Aung gets items [] and total 0', async () => {
    const res = await get(AUNG, '/v1/approvals/counts');
    expect(res.body).toStrictEqual({ total: 0, items: [] });
  });
});

describe('dashboard · My day shows the caller’s own day', () => {
  it('Scenario: with no supplier registered every section keeps its empty value and earnings stay off', async () => {
    const res = await get(AUNG, '/v1/dashboard/me');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      date: '2026-10-05',
      shifts_today: [],
      upcoming_bookings: [],
      completed_today_count: 0,
      unread_notifications: 0,
      pending: { leave_requests: 0, discount_requests: 0 },
      earnings_visible: false,
      earnings: null,
    });
    expect(res.body.generated_at).toBe('2026-10-05T16:00:00+06:30');
  });

  it('takes a date, refuses a later one, and has no employee id parameter', async () => {
    expect((await get(AUNG, '/v1/dashboard/me?date=2026-10-04')).body.date).toBe('2026-10-04');
    expect((await get(AUNG, '/v1/dashboard/me?date=2026-10-06')).status).toBe(422);
    const other = await get(AUNG, `/v1/dashboard/me?employee_id=${FIXTURE_IDS.employees.E001}`);
    expect(other.status).toBe(200);
  });
});
