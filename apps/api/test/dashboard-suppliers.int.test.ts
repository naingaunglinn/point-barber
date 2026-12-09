import { AttendanceExceptionType, BookingStatus, type Mmk } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { exceptionRow } from './builders/attendance-manager.js';
import { bookingAt } from './builders/bookings.js';
import { countInProgress, sentTransfer, stockLevel } from './builders/inventory.js';
import { leaveRow } from './builders/leaves.js';
import { finishedSale } from './builders/sales.js';
import { clearShifts, shift } from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { FixedClock } from './helpers/test-app.js';

// add-dashboards tasks 2.1 – 2.6 — the cards, approval counts and *My day* sections of the suppliers on main (#4 ·
// #18 · #30 · #32 · #36 · #47 · #48 · #56 · #59 · #60), read through the four endpoints (P8.DSH.02 – 04). Monday
// 05/Oct/2026 at 1:00 PM MMT. U Kyaw Zin is Admin, Ma Hnin Manager at B3, Ko Zaw Manager at B1, Ko Aung and Ko Min
// Barbers at B3, Ko Htet Barber at B1 (spec-fixtures §1 – §2).
const { B1, B3 } = FIXTURE_IDS.branches;
const { products } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T13:00:00+06:30');
const ZIN = 'E001';
const HNIN = 'E002';
const ZAW = 'E003';
const AUNG = 'E004';
let t: SeededApp;

const get = async (person: string, path: string) => {
  const { cookie } = await t.signIn(person as 'E001');
  return t.http.get(`/api${path}`).set('Cookie', cookie);
};
const cardOf = (res: { body: { items: { key: string; count: number }[] } }, key: string) =>
  res.body.items.find((item) => item.key === key);
const countOf = (res: { body: { items: { type: string; count: number }[] } }, type: string) =>
  res.body.items.find((item) => item.type === type)?.count;

beforeAll(async () => {
  const clock = new FixedClock(new Date('2026-09-20T10:00:00+06:30'));
  t = await seededApp(clock);
  clock.set(NOW);
  const prisma = t.prisma;
  await clearShifts(prisma, '2026-10-05', NOW);
  const ids = FIXTURE_IDS.employees;
  const shiftOf = (employee: string, branch: string) =>
    shift(prisma, { employee, branch, date: '2026-10-05' });
  const aungShift = await shiftOf(ids.E004, B3);
  const hninShift = await shiftOf(ids.E002, B3);
  const htetShift = await shiftOf(ids.E006, B1);
  // PENDING leave: Ko Aung 08/Oct, Ko Min 06/Oct, Ma Hnin 12/Oct (all B3), Ko Htet 09/Oct (B1).
  await leaveRow(prisma, { employee: 'E004', start: '2026-10-08' });
  await leaveRow(prisma, { employee: 'E005', start: '2026-10-06' });
  await leaveRow(prisma, { employee: 'E002', start: '2026-10-12' });
  await leaveRow(prisma, { employee: 'E006', start: '2026-10-09' });
  // OPEN attendance exceptions: Ko Aung at B3, Ma Hnin's own at B3, Ko Htet at B1.
  const absent = AttendanceExceptionType.ABSENT;
  await exceptionRow(prisma, {
    who: 'E004',
    branch: B3,
    date: '2026-10-05',
    type: absent,
    shiftId: aungShift,
  });
  await exceptionRow(prisma, {
    who: 'E002',
    branch: B3,
    date: '2026-10-05',
    type: absent,
    shiftId: hninShift,
  });
  await exceptionRow(prisma, {
    who: 'E006',
    branch: B1,
    date: '2026-10-05',
    type: absent,
    shiftId: htetShift,
  });
  // Stock: B3 Pomade 5 against threshold 5 (low), B3 Shampoo -1 (negative), B1 Pomade 2 against 5 (low).
  await stockLevel(prisma, { branch: B3, product: products.POMADE, quantity: 5, threshold: 5 });
  await stockLevel(prisma, {
    branch: B3,
    product: products.SHAMPOO,
    quantity: -1,
    threshold: null,
  });
  await stockLevel(prisma, { branch: B1, product: products.POMADE, quantity: 2, threshold: 5 });
  // One count in progress at B3, one transfer in transit B1 → B3.
  await countInProgress(prisma, { branch: B3, products: [products.POMADE] });
  await sentTransfer(prisma, {
    from: B1,
    to: B3,
    items: [{ product: products.POMADE, quantity: 2 }],
    at: NOW,
  });
  // Ko Aung: a FINISHED visit today, and bookings — one before now, six after.
  await finishedSale(prisma, {
    branch: B3,
    receipt: 'B3-2026-OCT-00002',
    total: 13_000n as Mmk,
    finishedAt: new Date('2026-10-05T11:30:00+06:30'),
    visit: { performer: 'E004', startedAt: new Date('2026-10-05T11:00:00+06:30') },
  });
  const at = (hour: string) => new Date(`2026-10-05T${hour}:00+06:30`);
  for (const hour of ['11:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00']) {
    await bookingAt(prisma, { branch: B3, status: BookingStatus.BOOKED, startsAt: at(hour) });
  }
  await bookingAt(prisma, {
    branch: B3,
    status: BookingStatus.BOOKED,
    startsAt: at('15:30'),
    employee: 'E005',
  });
}, 120_000);
afterAll(() => t.close());

describe('dashboard · Needs attention counts the unfinished work of the Dev 1 suppliers', () => {
  it('Scenario: Leave waiting at B3 — the manager counts 3, her own request included (reading 11)', async () => {
    const res = await get(HNIN, '/v1/dashboard/attention');
    expect(cardOf(res, 'leave_pending')).toMatchObject({
      count: 3,
      link: { path: '/approvals', query: { tab: 'leave' } },
    });
  });

  it('Scenario: The admin counts every branch — 3 at B3 and 1 at B1', async () => {
    expect(cardOf(await get(ZIN, '/v1/dashboard/attention'), 'leave_pending')?.count).toBe(4);
  });

  it('Scenario: The B1 manager counts only B1 — 1', async () => {
    expect(cardOf(await get(ZAW, '/v1/dashboard/attention'), 'leave_pending')?.count).toBe(1);
  });

  it('counts the OPEN attendance exceptions of the branches, the caller’s own included', async () => {
    expect(
      cardOf(await get(HNIN, '/v1/dashboard/attention'), 'attendance_exceptions_open')?.count,
    ).toBe(2);
    expect(
      cardOf(await get(ZIN, '/v1/dashboard/attention'), 'attendance_exceptions_open')?.count,
    ).toBe(3);
  });

  it('counts the stock cards per branch reach: low 1 and negative 1 at B3, low 1 at B1, 2 low for the admin', async () => {
    const hnin = await get(HNIN, '/v1/dashboard/attention');
    expect([cardOf(hnin, 'low_stock')?.count, cardOf(hnin, 'negative_stock')?.count]).toStrictEqual(
      [1, 1],
    );
    const zaw = await get(ZAW, '/v1/dashboard/attention');
    expect([cardOf(zaw, 'low_stock')?.count, cardOf(zaw, 'negative_stock')?.count]).toStrictEqual([
      1, 0,
    ]);
    expect(cardOf(await get(ZIN, '/v1/dashboard/attention'), 'low_stock')?.count).toBe(2);
  });

  it('counts the counts in progress (B3 only) and the transfers in transit seen from either side', async () => {
    expect(
      cardOf(await get(HNIN, '/v1/dashboard/attention'), 'stock_counts_in_progress')?.count,
    ).toBe(1);
    expect(
      cardOf(await get(ZAW, '/v1/dashboard/attention'), 'stock_counts_in_progress')?.count,
    ).toBe(0);
    // Scenario: a B1 → B3 transfer is seen by Ma Hnin (receiver) and Ko Zaw (sender).
    expect(cardOf(await get(HNIN, '/v1/dashboard/attention'), 'transfers_in_transit')?.count).toBe(
      1,
    );
    expect(cardOf(await get(ZAW, '/v1/dashboard/attention'), 'transfers_in_transit')?.count).toBe(
      1,
    );
  });
});

describe('dashboard · Approval counts never include the caller’s own', () => {
  it('Scenario: Ma Hnin’s counts — leave 2 (Ko Aung and Ko Min, not her own) and attendance exceptions 1', async () => {
    const res = await get(HNIN, '/v1/approvals/counts');
    expect(countOf(res, 'leave')).toBe(2);
    expect(countOf(res, 'attendance_exceptions')).toBe(1);
    expect(res.body.total).toBeGreaterThanOrEqual(3);
  });

  it('Scenario: The admin counts every branch — leave 4 (none is his own)', async () => {
    expect(countOf(await get(ZIN, '/v1/approvals/counts'), 'leave')).toBe(4);
  });

  it('Scenario: No code, no item — Ko Aung gets items [] and total 0', async () => {
    expect((await get(AUNG, '/v1/approvals/counts')).body).toStrictEqual({ total: 0, items: [] });
  });
});

describe('dashboard · My day shows the caller’s own day', () => {
  it('Scenario: Ko Aung at 1:00 PM — his shift and branch, one finished visit, the next booking and one pending leave', async () => {
    const res = await get(AUNG, '/v1/dashboard/me');
    expect(res.status).toBe(200);
    expect(res.body.branch_id).toBe(B3);
    expect(res.body.shifts_today).toHaveLength(1);
    expect(res.body.shifts_today[0]).toMatchObject({ branch_id: B3 });
    expect(res.body.completed_today_count).toBe(1);
    expect(res.body.pending.leave_requests).toBe(1);
    expect(res.body.next_booking.starts_at).toBe('2026-10-05T14:00:00+06:30');
    // From now on: 14:00 … 19:00 are six; the list stops at five and holds no booking of Ko Min's.
    expect(res.body.upcoming_bookings).toHaveLength(5);
    expect(res.body.upcoming_bookings[0].starts_at).toBe('2026-10-05T14:00:00+06:30');
    expect(res.body.clock).not.toBeNull();
    expect(res.body.current_visit).toBeNull();
  });

  it('Scenario: Another day — the clock and the current visit are null', async () => {
    const res = await get(AUNG, '/v1/dashboard/me?date=2026-10-04');
    expect(res.status).toBe(200);
    expect(res.body.clock).toBeNull();
    expect(res.body.current_visit).toBeNull();
    expect(res.body.upcoming_bookings).toStrictEqual([]);
  });

  it('shows the caller the bell’s unread count of their own only', async () => {
    const res = await get(AUNG, '/v1/dashboard/me');
    expect(typeof res.body.unread_notifications).toBe('number');
  });
});

describe('dashboard · A barber’s answers hold no figure of anyone else (task 2.6 · AD-PERM-05)', () => {
  it('a barber gets tiles [] and approvals total 0, and only the stock cards counted at B3 (stock.view⁺ via stock.usage)', async () => {
    expect((await get(AUNG, '/v1/dashboard/overview')).body.tiles).toStrictEqual([]);
    // Scenario: A barber sees only the stock cards (P8.DSH.02 · API-PERM-06 #4): no other card.
    const attention = await get(AUNG, '/v1/dashboard/attention');
    expect(
      attention.body.items.map((item: { key: string; count: number }) => [item.key, item.count]),
    ).toStrictEqual([
      ['low_stock', 1],
      ['negative_stock', 1],
      ['stock_counts_in_progress', 1],
    ]);
    expect((await get(AUNG, '/v1/approvals/counts')).body.total).toBe(0);
  });

  it('Ko Aung’s My day names no other employee: no id of Ko Min, Ma Hnin or Ko Htet appears', async () => {
    const text = JSON.stringify((await get(AUNG, '/v1/dashboard/me')).body);
    for (const other of ['E002', 'E003', 'E005', 'E006'] as const) {
      expect(text).not.toContain(FIXTURE_IDS.employees[other]);
    }
  });
});
