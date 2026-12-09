import { randomUUID } from 'node:crypto';

import { AuditSource, DiscountRequestStatus, DiscountType, ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildClosedDay, insertCashOut, insertCashReturn } from './builders/cash-closing.js';
import { buildAssignment, buildFinalizedRun } from './builders/commission.js';
import { draftPurchase } from './builders/inventory.js';
import { jobRow, ownerBoss } from './builders/jobs.js';
import { finished, mmt } from './helpers/estimate-sales.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';

// add-dashboards tasks 5.2 – 5.6 (part C3) — the discount, must-return, days-not-closed, payroll, jobs and purchase
// cards, the discount and purchase approval counts and the *My day* earnings, of the suppliers on `main`, read through
// the endpoints (P8.DSH.02 – 04). Monday 05/Oct/2026 at 4:00 PM MMT. U Kyaw Zin is Admin, Ma Hnin Manager at B3, Ko Zaw
// Manager at B1, Ko Aung and Ko Min Barbers at B3, Ko Htet Barber at B1 (spec-fixtures §1 – §2).
const { branches, users, products } = FIXTURE_IDS;
const { B1, B3 } = branches;
const NOW = new Date('2026-10-05T16:00:00+06:30');
const MUST_RETURN = 'Temporary withdrawal — to be returned (owner / staff)';
let t: SeededApp;

const get = async (person: 'E001' | 'E002' | 'E003' | 'E004' | 'E005', path: string) => {
  const { cookie } = await t.signIn(person);
  return t.http.get(`/api${path}`).set('Cookie', cookie);
};
interface Card {
  readonly key: string;
  readonly count: number;
  readonly amount?: number | null;
  readonly link: { path: string; query: Record<string, unknown> };
}
const cardOf = (res: { body: { items: Card[] } }, key: string): Card | undefined =>
  res.body.items.find((item) => item.key === key);
const countOf = (res: { body: { items: { type: string; count: number }[] } }, type: string) =>
  res.body.items.find((item) => item.type === type)?.count;

async function openSale(branch: string): Promise<string> {
  const id = randomUUID();
  await t.prisma.sales.create({
    data: { id, client_request_id: randomUUID(), branch_id: branch },
  });
  return id;
}

async function pendingRequest(
  branch: string,
  by: string,
  status: number = DiscountRequestStatus.PENDING,
) {
  await t.prisma.discount_requests.create({
    data: {
      id: randomUUID(),
      sale_id: await openSale(branch),
      requested_by_user_id: by,
      requested_at: NOW,
      discount_type: DiscountType.PERCENT,
      discount_percent: 10,
      reason: 'Regular customer',
      status,
      ...(status === DiscountRequestStatus.PENDING
        ? {}
        : { decided_by_user_id: users.E002, decided_at: NOW }),
    },
  });
}

async function requestPost(purchaseId: string, branch: string): Promise<void> {
  await t.prisma.audit_events.create({
    data: {
      id: randomUUID(),
      // A request stands while no edit has moved `updated_at` past it (P6-RULE-08): the row was written just now.
      occurred_at: new Date(Date.now() + 1_000),
      actor_user_id: users.E002,
      source: AuditSource.APP,
      action: 'purchase.request_post',
      entity_type: 'purchases',
      entity_id: purchaseId,
      branch_id: branch,
    },
  });
}

beforeAll(async () => {
  t = await startSeededApp({ now: NOW });
  const prisma = t.prisma;

  // Discount requests: Ko Aung's at B3, Ma Hnin's own at B3, Ko Htet's at B1 — and one decided (not counted).
  await pendingRequest(B3, users.E004);
  await pendingRequest(B3, users.E002);
  await pendingRequest(B1, users.E006);
  await pendingRequest(B3, users.E005, DiscountRequestStatus.REJECTED);

  // Must-return cash outs: B3 50,000, B3 30,000 with 20,000 returned (10,000 owed), B1 20,000 — and a cancelled one.
  await insertCashOut(prisma, { reason: MUST_RETURN, amount: 50_000n, date: '2026-10-05' });
  const part = await insertCashOut(prisma, {
    reason: MUST_RETURN,
    amount: 30_000n,
    date: '2026-10-05',
  });
  await insertCashReturn(prisma, { cashOutId: part, amount: 20_000n, date: '2026-10-05' });
  await insertCashOut(prisma, {
    reason: MUST_RETURN,
    amount: 20_000n,
    date: '2026-10-03',
    branch: B1,
  });
  await insertCashOut(prisma, { reason: MUST_RETURN, amount: 9_000n, cancelled: true });
  // Days not closed: B3 05/Oct (above) and B1 03/Oct count; B3 04/Oct is CLOSED; B3 20/Sep is older than 14 days.
  await insertCashOut(prisma, { date: '2026-10-04' });
  await buildClosedDay(prisma, B3, '2026-10-04');
  await insertCashOut(prisma, { date: '2026-09-20' });

  // Payroll: DRAFT, CALCULATED, FINALIZED and PUBLISHED count; PAID and CANCELLED do not (reading 12).
  for (const [index, status] of ([1, 2, 3, 4, 5, 0] as const).entries()) {
    const month = String(index + 1).padStart(2, '0');
    await buildFinalizedRun(prisma, { start: `2026-${month}-01`, end: `2026-${month}-28`, status });
  }
  // A test user whose only `payroll.view` is at B3 (scenario "No pay card at branch scope").
  await assignRole(prisma, {
    name: 'Branch pay viewer',
    employeeId: FIXTURE_IDS.employees.E005,
    codes: ['payroll.view'],
    scope: ScopeType.BRANCHES,
    branchIds: [B3],
  });

  // Jobs: two queues with a failure in the last 24 hours (one twice) and one whose failure is older.
  const boss = await ownerBoss(t.db.ownerUrl);
  await jobRow(boss, 'exports.purge', 'failed', {
    completedOn: new Date('2026-10-05T10:00:00+06:30'),
  });
  await jobRow(boss, 'exports.purge', 'failed', {
    completedOn: new Date('2026-10-05T11:00:00+06:30'),
  });
  await jobRow(boss, 'uploads.purge', 'failed', {
    completedOn: new Date('2026-10-05T12:00:00+06:30'),
  });
  await jobRow(boss, 'integrity.check', 'failed', {
    completedOn: new Date('2026-10-03T12:00:00+06:30'),
  });
  await boss.stop();

  // Purchases: P1 waiting at B3 (request standing), P2 waiting with lines at B1 and B3, P3 a plain draft.
  const line = (branch: string) => ({
    branch,
    product: products.POMADE,
    quantity: 5,
    unitCost: 9_000n as never,
  });
  const p1 = await draftPurchase(prisma, { lines: [line(B3)] });
  await requestPost(p1.purchaseId, B3);
  const p2 = await draftPurchase(prisma, { lines: [line(B1), line(B3)] });
  await requestPost(p2.purchaseId, B3);
  await draftPurchase(prisma, { lines: [line(B3)] });

  // Earnings: Ko Aung 3,000 on 02/Oct and 13,000 today; Ko Min 8,000 today.
  const plan = (
    await prisma.commission_plans.findFirstOrThrow({ where: { name_mm: 'Point ပုံမှန်' } })
  ).id;
  await buildAssignment(prisma, { employee: 'E004', plan, from: '2026-09-01' });
  await buildAssignment(prisma, { employee: 'E005', plan, from: '2026-09-01' });
  await finished(t, 'E004', 3_000, mmt('2026-10-02'));
  await finished(t, 'E004', 13_000, mmt('2026-10-05', '11:20:00'));
  await finished(t, 'E005', 8_000, mmt('2026-10-05', '10:42:00'));
}, 180_000);
afterAll(() => t.close());

describe('dashboard · Needs attention — the discount requests', () => {
  it('counts the PENDING requests of the branches, the caller’s own included (reading 11)', async () => {
    const hnin = cardOf(await get('E002', '/v1/dashboard/attention'), 'discount_requests_pending');
    expect(hnin).toMatchObject({
      count: 2,
      link: { path: '/approvals', query: { tab: 'discount' } },
    });
    expect(
      cardOf(await get('E003', '/v1/dashboard/attention'), 'discount_requests_pending')?.count,
    ).toBe(1);
    expect(
      cardOf(await get('E001', '/v1/dashboard/attention'), 'discount_requests_pending')?.count,
    ).toBe(3);
  });

  it('Scenario: A barber has no card — Ko Aung holds no discount.approve', async () => {
    const res = await get('E004', '/v1/dashboard/attention');
    expect(cardOf(res, 'discount_requests_pending')).toBeUndefined();
  });
});

describe('dashboard · Approval counts — discount requests and purchase posts', () => {
  it('Scenario: Ma Hnin’s counts — Ko Aung’s request, not her own', async () => {
    expect(countOf(await get('E002', '/v1/approvals/counts'), 'discount_requests')).toBe(1);
  });

  it('counts every pending request for the admin, none of them his own, and one for the B1 manager', async () => {
    expect(countOf(await get('E001', '/v1/approvals/counts'), 'discount_requests')).toBe(3);
    expect(countOf(await get('E003', '/v1/approvals/counts'), 'discount_requests')).toBe(1);
  });

  it('counts the purchases the admin may post — both waiting ones, each with a standing request', async () => {
    const res = await get('E001', '/v1/approvals/counts');
    expect(
      res.body.items.find((item: { type: string }) => item.type === 'purchase_posts'),
    ).toMatchObject({
      count: 2,
      link: { path: '/approvals', query: { tab: 'purchases' } },
    });
  });

  it('Scenario: No code, no item — the manager holds no purchase.post, so no purchase_posts item', async () => {
    expect(countOf(await get('E002', '/v1/approvals/counts'), 'purchase_posts')).toBeUndefined();
  });
});

describe('dashboard · Needs attention — purchases, must-return, closings, payroll and jobs', () => {
  it('purchases_to_post counts the DRAFTs whose request stands (a plain draft and a posted one are left out)', async () => {
    const zin = cardOf(await get('E001', '/v1/dashboard/attention'), 'purchases_to_post');
    expect(zin).toMatchObject({
      count: 2,
      link: { path: '/approvals', query: { tab: 'purchases' } },
    });
    expect(
      cardOf(await get('E002', '/v1/dashboard/attention'), 'purchases_to_post'),
    ).toBeUndefined();
  });

  it('must_return_outstanding counts what is still owed, with its amount: B3 60,000 in 2, B1 20,000, all 80,000 in 3', async () => {
    const hnin = cardOf(await get('E002', '/v1/dashboard/attention'), 'must_return_outstanding');
    expect(hnin).toMatchObject({
      count: 2,
      amount: 60_000,
      link: { path: '/finance/to-be-returned' },
    });
    const zaw = cardOf(await get('E003', '/v1/dashboard/attention'), 'must_return_outstanding');
    expect([zaw?.count, zaw?.amount]).toStrictEqual([1, 20_000]);
    const zin = cardOf(await get('E001', '/v1/dashboard/attention'), 'must_return_outstanding');
    expect([zin?.count, zin?.amount]).toStrictEqual([3, 80_000]);
  });

  it('days_not_closed counts the branch-days of the last 14 days with money movement and no CLOSED row', async () => {
    expect(cardOf(await get('E002', '/v1/dashboard/attention'), 'days_not_closed')).toMatchObject({
      count: 1,
      link: { path: '/closing', query: { needs_closing: true, status: 1 } },
    });
    expect(cardOf(await get('E001', '/v1/dashboard/attention'), 'days_not_closed')?.count).toBe(2);
    expect(cardOf(await get('E003', '/v1/dashboard/attention'), 'days_not_closed')?.count).toBe(1);
  });

  it('payroll_unpaid counts the runs with status 1 – 4 for the company-scope holder', async () => {
    expect(cardOf(await get('E001', '/v1/dashboard/attention'), 'payroll_unpaid')).toMatchObject({
      count: 4,
      link: { path: '/finance/payroll-runs' },
    });
  });

  it('Scenario: No pay card at branch scope — payroll.view through a B3 assignment gets none', async () => {
    expect(cardOf(await get('E005', '/v1/dashboard/attention'), 'payroll_unpaid')).toBeUndefined();
    expect(cardOf(await get('E002', '/v1/dashboard/attention'), 'payroll_unpaid')).toBeUndefined();
  });

  it('jobs_failing counts the queues with a failure in the last 24 hours, company scope only', async () => {
    expect(cardOf(await get('E001', '/v1/dashboard/attention'), 'jobs_failing')).toMatchObject({
      count: 2,
      link: { path: '/settings/jobs' },
    });
    expect(cardOf(await get('E002', '/v1/dashboard/attention'), 'jobs_failing')).toBeUndefined();
  });
});

describe('dashboard · My day — pending discount requests and own earnings', () => {
  it('counts the caller’s own PENDING requests only (Ko Aung 1, Ko Min 0 — his is decided)', async () => {
    expect((await get('E004', '/v1/dashboard/me')).body.pending.discount_requests).toBe(1);
    expect((await get('E005', '/v1/dashboard/me')).body.pending.discount_requests).toBe(0);
    expect((await get('E002', '/v1/dashboard/me')).body.pending.discount_requests).toBe(1);
  });

  const flags = async (setting: boolean, aung: boolean | null, min: boolean | null) => {
    await storeSetting(t, 'dashboard.show_own_earnings_all', setting, {
      at: new Date(Date.now() + 1),
    });
    await t.prisma.employees.update({
      where: { id: FIXTURE_IDS.employees.E004 },
      data: { show_own_earnings: aung },
    });
    await t.prisma.employees.update({
      where: { id: FIXTURE_IDS.employees.E005 },
      data: { show_own_earnings: min },
    });
  };

  it('Scenario: The company setting off, no override — earnings_visible false, earnings null', async () => {
    await flags(false, null, null);
    const res = await get('E004', '/v1/dashboard/me');
    expect([res.body.earnings_visible, res.body.earnings]).toStrictEqual([false, null]);
  });

  it('Scenario: The setting off, his override Show — his own figures, 13,000 today and 16,000 this month', async () => {
    await flags(false, true, null);
    const res = await get('E004', '/v1/dashboard/me');
    expect(res.body.earnings_visible).toBe(true);
    expect(res.body.earnings).toMatchObject({
      today_sales_amount: 13_000,
      month_sales_amount: 16_000,
      note: 'final_at_month_end',
    });
    const mine = await t.http
      .get('/api/v1/me/earnings?month=2026-10')
      .set('Cookie', (await t.signIn('E004')).cookie);
    expect(res.body.earnings).toMatchObject({
      today_sales_amount: mine.body.today_sales_amount,
      month_sales_amount: mine.body.month_sales_amount,
      commission_estimate_amount: mine.body.commission_estimate_amount,
    });
  });

  it('Scenario: The setting on, his override Hide — earnings_visible false, earnings null', async () => {
    await flags(true, false, null);
    const res = await get('E004', '/v1/dashboard/me');
    expect([res.body.earnings_visible, res.body.earnings]).toStrictEqual([false, null]);
  });

  it('Scenario: The setting on, no override — Ko Min sees his own 8,000 and none of Ko Aung’s sales', async () => {
    await flags(true, null, null);
    const res = await get('E005', '/v1/dashboard/me');
    expect(res.body.earnings_visible).toBe(true);
    expect(res.body.earnings).toMatchObject({
      today_sales_amount: 8_000,
      month_sales_amount: 8_000,
    });
    expect(JSON.stringify(res.body)).not.toContain(FIXTURE_IDS.employees.E004);
  });
});
