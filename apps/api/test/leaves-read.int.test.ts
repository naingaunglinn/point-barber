import { type Leave, LeaveStatus, leaveSchema, moneyFromWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { bookingAt } from './builders/bookings.js';
import { leaveRow } from './builders/leaves.js';
import { U, body, leavesHttp, type LeavesHttp } from './helpers/leaves-http.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-leave-requests task 3.7 — leave "A leave never cancels or moves a booking" and "Read one leave" (P2.LV.04 ·
// P2.LV.09 · P2-RULE-11 · P2-RULE-09 · D-BKG-19 · API-PERM-03 · design D7). Monday 05/Oct/2026; Ko Aung's two BOOKED
// bookings of 08/Oct (Ma Su 10:00 AM, Ko Phyo 2:00 PM) at B3.
const at = (local: string) => new Date(`${local}+06:30`);
const { B3 } = FIXTURE_IDS.branches;
let t: SeededApp;
let api: LeavesHttp;

beforeAll(async () => {
  t = await startSeededApp({ now: at('2026-10-05T11:00:00') });
  api = await leavesHttp(t, ['E001', 'E002', 'E003', 'E004', 'E005']);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  t.clock?.set(at('2026-10-05T11:00:00'));
  // hard-delete: CG-TEST-09 — every test builds the leaves and bookings it reads
  await t.prisma.leaves.deleteMany();
  // hard-delete: CG-TEST-09 — items first: they reference the bookings
  await t.prisma.booking_items.deleteMany();
  // hard-delete: CG-TEST-09 — the bookings of the previous test
  await t.prisma.bookings.deleteMany();
});

const leaveOf = (answer: { body: unknown }): Leave => leaveSchema.parse(answer.body);
const problemOf = (answer: { body: unknown }) => answer.body as Record<string, unknown>;

async function bookings() {
  const su = await bookingAt(t.prisma, {
    branch: B3,
    status: 1,
    startsAt: at('2026-10-08T10:00:00'),
  });
  const phyo = await bookingAt(t.prisma, {
    branch: B3,
    status: 1,
    startsAt: at('2026-10-08T14:00:00'),
    customer: { id: FIXTURE_IDS.customers.MA_SU, name: 'Ko Phyo' },
    items: [{ service: FIXTURE_IDS.services.HAIRCUT, price: moneyFromWire(10000), minutes: 45 }],
  });
  return [su, phyo];
}
const snapshot = async () =>
  (
    await t.prisma.bookings.findMany({
      orderBy: { starts_at: 'asc' },
      select: {
        id: true,
        status: true,
        starts_at: true,
        ends_at: true,
        block_starts_at: true,
        block_ends_at: true,
        booked_employee_id: true,
        branch_id: true,
        updated_at: true,
      },
    })
  ).map((row) => JSON.stringify(row));

describe('add-leave-requests · leave · A leave never cancels or moves a booking', () => {
  it('Scenario: Approved over two bookings — create, approve, reject and cancel leave both bookings as they were', async () => {
    await bookings();
    const before = await snapshot();
    const created = leaveOf(await api.create('E004', body('2026-10-08')));
    expect(created.affected_bookings).toHaveLength(2);
    expect(await snapshot()).toStrictEqual(before);
    expect((await api.approve('E002', created.id)).status).toBe(200);
    expect(await snapshot()).toStrictEqual(before);
    expect((await api.cancel('E002', created.id)).status).toBe(200);
    expect(await snapshot()).toStrictEqual(before);
    const second = leaveOf(await api.create('E004', body('2026-10-08')));
    expect((await api.reject('E002', second.id, { decision_note: 'No' })).status).toBe(200);
    expect(await snapshot()).toStrictEqual(before);
    const bookingsNow = await t.prisma.bookings.findMany({
      select: { status: true, booked_employee_id: true },
    });
    expect(bookingsNow.map((row) => row.status)).toStrictEqual([1, 1]);
  });
});

describe('add-leave-requests · leave · Read one leave', () => {
  it('Scenario: The list on its own — Ma Hnin reads the two bookings of the 08/Oct leave', async () => {
    const [su, phyo] = await bookings();
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const res = await api.affected('E002', id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      items: [
        { booking_id: su, starts_at: '2026-10-08T10:00:00+06:30', status: 1, branch_id: B3 },
        { booking_id: phyo, ends_at: '2026-10-08T14:45:00+06:30', customer_name: 'Ko Phyo' },
      ],
    });
  });

  it('GET one carries the bookings, a CANCELLED or REJECTED leave has []', async () => {
    const [su] = await bookings();
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const leave = leaveOf(await api.read('E002', id));
    expect(leave.affected_bookings?.[0]?.booking_id).toBe(su);
    expect(leave.affected_bookings).toHaveLength(2);
    const rejected = await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-08',
      status: LeaveStatus.REJECTED,
    });
    expect(leaveOf(await api.read('E002', rejected)).affected_bookings).toStrictEqual([]);
    expect((await api.affected('E002', rejected)).body).toStrictEqual({ items: [] });
  });

  it('Scenario: The employee of a leave requested for him — Ko Min reads it, requested by Ma Hnin', async () => {
    const id = await leaveRow(t.prisma, {
      employee: 'E005',
      requestedBy: 'E002',
      start: '2026-10-04',
      end: '2026-10-06',
    });
    const res = await api.read('E005', id);
    expect(res.status).toBe(200);
    expect(leaveOf(res)).toMatchObject({
      id,
      employee_id: FIXTURE_IDS.employees.E005,
      requested_by_user_id: U.E002,
    });
    expect((await api.affected('E005', id)).status).toBe(200);
  });

  it('Scenario: A manager of another branch is 404; a colleague without a code is 403 leave.view', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    for (const read of [api.read, api.affected]) {
      const zaw = await read('E003', id);
      expect(zaw.status).toBe(404);
      expect(problemOf(zaw).code).toBe('not_found');
      const colleague = await read('E005', id);
      expect(colleague.status).toBe(403);
      expect(problemOf(colleague)).toMatchObject({
        code: 'forbidden',
        context: { required: 'leave.view' },
      });
    }
  });

  it('an unknown id: 404 for a holder, 403 leave.view for a barber', async () => {
    const unknown = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';
    expect((await api.read('E002', unknown)).status).toBe(404);
    const barber = await api.read('E004', unknown);
    expect(barber.status).toBe(403);
    expect(problemOf(barber).context).toMatchObject({ required: 'leave.view' });
  });
});
