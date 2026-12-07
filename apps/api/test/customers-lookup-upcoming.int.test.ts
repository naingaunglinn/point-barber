import { BookingStatus, moneyFromWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { bookingAt } from './builders/bookings.js';
import {
  B3,
  MA_SU_PHONE,
  S,
  T1,
  type BookingWorld,
  bookingBody,
  bookingWorld,
  who,
} from './helpers/booking-create.js';

// add-staff-booking task 5.1 (tests first) — `GET /v1/customers/lookup` lists `upcoming_bookings` (P3.CUS.02 · P3-RULE-03
// · spec `customers` "The Finish step looks a customer up by phone"): `{ id, starts_at, branch_id }` of the customer's
// BOOKED bookings from now on at a branch in the caller's read scope, ordered by start. Clock: 05/Oct/2026 10:00 AM MMT.
let w: BookingWorld;
beforeAll(async () => {
  w = await bookingWorld();
}, 120_000);
afterEach(() => w.reset());
afterAll(() => w.close());

const lookup = (person: (typeof who)[keyof typeof who]) =>
  w.get(person, `/customers/lookup?phone=${encodeURIComponent(MA_SU_PHONE)}`);

async function makeBkSu(): Promise<string> {
  const res = await w.book(
    who.hnin,
    bookingBody({ manage_token: T1, starts_at: '2026-10-05T14:00:00+06:30' }),
  );
  expect(res.status).toBe(201);
  return res.body.id;
}

describe('the lookup lists the upcoming bookings in the read scope', () => {
  it('Scenario: an upcoming booking at the caller’s branch — Ko Min sees BK-SU', async () => {
    const id = await makeBkSu();
    const res = await lookup(who.min);
    expect(res.status).toBe(200);
    expect(res.body.customer.upcoming_bookings).toStrictEqual([
      { id, starts_at: '2026-10-05T14:00:00+06:30', branch_id: B3 },
    ]);
  });

  it('Scenario: the upcoming booking is outside the read scope — Ko Htet (B1) sees []', async () => {
    await makeBkSu();
    const res = await lookup(who.htet);
    expect(res.body.customer.upcoming_bookings).toStrictEqual([]);
  });

  it('Scenario: past, started and cancelled bookings are not upcoming — only BK-SU is listed', async () => {
    const id = await makeBkSu();
    const item = [{ service: S.HAIRCUT, price: moneyFromWire(10000), minutes: 30 }];
    const row = (status: number, startsAt: string) =>
      bookingAt(w.prisma, {
        branch: B3,
        status: status as never,
        startsAt: new Date(startsAt),
        items: item,
        customer: { id: FIXTURE_IDS.customers.MA_SU, name: 'Ma Su' },
      });
    await row(BookingStatus.BOOKED, '2026-10-05T09:30:00+06:30');
    await row(BookingStatus.STARTED, '2026-10-05T09:00:00+06:30');
    await row(BookingStatus.CANCELLED, '2026-10-07T11:00:00+06:30');
    const res = await lookup(who.min);
    expect(
      res.body.customer.upcoming_bookings.map((booking: { id: string }) => booking.id),
    ).toStrictEqual([id]);
  });

  it('a customer without a booking has []', async () => {
    const res = await lookup(who.min);
    expect(res.body.customer.upcoming_bookings).toStrictEqual([]);
  });
});
