import { BookingStatus, moneyFromWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { bookingAt } from './builders/bookings.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-employee-management task 5.5 — organization spec "Leaving lists the barber's future bookings and does
// not cancel them" (P1.EMP.05 · D-BKG-19 · AD-EMP-03 · design D7). Monday 05/Oct/2026, 5:00 PM MMT.
// Bookings are written by the SQL builder; the booking endpoints are never used.
const E = FIXTURE_IDS.employees;
const { B3 } = FIXTURE_IDS.branches;
const MA_SU = { id: FIXTURE_IDS.customers.MA_SU, name: 'Ma Su' };
const KO_PHYO = { id: FIXTURE_IDS.customers.MA_SU, name: 'Ko Phyo' };
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T17:00:00+06:30') });
  kyawZin = await t.signIn('E001');
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  // hard-delete: CG-TEST-09 — every scenario builds the bookings it reads (items first: they reference bookings)
  await t.prisma.booking_items.deleteMany({});
  // hard-delete: CG-TEST-09 — each scenario starts with no bookings (bookings_no_overlap is per barber)
  await t.prisma.bookings.deleteMany({});
});

const at = (iso: string) => new Date(iso);
const setStatus = (id: string, body: object) =>
  t.http.post(`/api/v1/employees/${id}/status`).set('Cookie', kyawZin.cookie).send(body);
const book = (
  employee: 'E004' | 'E005' | 'E006' | 'E007',
  iso: string,
  status: number = BookingStatus.BOOKED,
  customer = MA_SU,
) =>
  bookingAt(t.prisma, {
    branch: B3,
    status: status as BookingStatus,
    startsAt: at(iso),
    employee,
    customer,
  });

describe('add-employee-management · organization · Leaving lists the barber future bookings', () => {
  it("Scenario: Ko Aung's five later bookings, in order, and none of them changes", async () => {
    const ids = [
      await book('E004', '2026-10-12T14:00:00+06:30'),
      await book('E004', '2026-10-09T13:00:00+06:30', BookingStatus.BOOKED, KO_PHYO),
      await book('E004', '2026-10-08T10:00:00+06:30'),
      await book('E004', '2026-10-09T12:30:00+06:30'),
      await book('E004', '2026-10-08T14:00:00+06:30', BookingStatus.BOOKED, KO_PHYO),
    ];
    // BK-SU started at 2:00 PM today, before the request: not listed.
    await book('E004', '2026-10-05T14:00:00+06:30');
    const res = await setStatus(E.E004, { status: 2 });
    expect(res.status).toBe(200);
    expect(res.body.warnings).toStrictEqual([
      {
        code: 'future_bookings',
        items: [
          { id: ids[2], starts_at: '2026-10-08T10:00:00+06:30', customer_name: 'Ma Su' },
          { id: ids[4], starts_at: '2026-10-08T14:00:00+06:30', customer_name: 'Ko Phyo' },
          { id: ids[3], starts_at: '2026-10-09T12:30:00+06:30', customer_name: 'Ma Su' },
          { id: ids[1], starts_at: '2026-10-09T13:00:00+06:30', customer_name: 'Ko Phyo' },
          { id: ids[0], starts_at: '2026-10-12T14:00:00+06:30', customer_name: 'Ma Su' },
        ],
      },
    ]);
    // D-BKG-19: the bookings are not changed.
    const rows = await t.prisma.bookings.findMany({ where: { id: { in: ids } } });
    expect(rows).toHaveLength(5);
    for (const row of rows) {
      expect([row.status, row.booked_employee_id]).toStrictEqual([BookingStatus.BOOKED, E.E004]);
    }
  });

  it('Scenario: Cancelled and started bookings are not listed', async () => {
    const listed = await book('E006', '2026-10-08T10:00:00+06:30');
    await book('E006', '2026-10-08T11:00:00+06:30', BookingStatus.CANCELLED);
    await book('E006', '2026-10-05T18:00:00+06:30', BookingStatus.STARTED);
    const res = await setStatus(E.E006, { status: 0 });
    expect(res.status).toBe(200);
    expect(res.body.warnings).toStrictEqual([
      {
        code: 'future_bookings',
        items: [{ id: listed, starts_at: '2026-10-08T10:00:00+06:30', customer_name: 'Ma Su' }],
      },
    ]);
  });

  it('Scenario: The boundary is the moment of the request — 5:00 PM is out, 5:01 PM is in', async () => {
    // The 5:00 PM booking lasts one minute, so the 5:01 PM one only touches it (bookings_no_overlap is '[)').
    await bookingAt(t.prisma, {
      branch: B3,
      status: BookingStatus.BOOKED,
      startsAt: at('2026-10-05T17:00:00+06:30'),
      employee: 'E007',
      items: [{ service: FIXTURE_IDS.services.HAIRCUT, price: moneyFromWire(10000), minutes: 1 }],
    });
    const later = await book('E007', '2026-10-05T17:01:00+06:30');
    const res = await setStatus(E.E007, { status: 3 });
    expect(res.body.warnings).toStrictEqual([
      {
        code: 'future_bookings',
        items: [{ id: later, starts_at: '2026-10-05T17:01:00+06:30', customer_name: 'Ma Su' }],
      },
    ]);
  });

  it('Scenario: Nothing to warn about, and re-activation has no warnings', async () => {
    const none = await setStatus(E.E005, { status: 2 });
    expect([none.status, none.body.warnings]).toStrictEqual([200, []]);
    await book('E005', '2026-10-08T10:00:00+06:30');
    const back = await setStatus(E.E005, { status: 1 });
    expect([back.status, back.body.warnings]).toStrictEqual([200, []]);
  });

  it('Scenario: The query ends in LIMIT WARNING_ITEMS_MAX — 1,001 rows give 1,000 and a warn line', async () => {
    const start = at('2026-11-01T10:00:00+06:30').getTime();
    // One 30-minute booking after the other: the same barber's blocks may touch, never overlap.
    await Promise.all(
      Array.from({ length: 1_001 }, (_, index) =>
        book('E004', new Date(start + index * 30 * 60_000).toISOString()),
      ),
    );
    await setStatus(E.E004, { status: 1 });
    t.logs.length = 0;
    const res = await setStatus(E.E004, { status: 3 });
    expect(res.status).toBe(200);
    const [entry] = res.body.warnings;
    expect(entry.code).toBe('future_bookings');
    expect(entry.items).toHaveLength(1_000);
    expect(
      t.logs.filter((line) => line.level === 40 && String(line.msg).includes('future_bookings')),
    ).toHaveLength(1);
  });
});
