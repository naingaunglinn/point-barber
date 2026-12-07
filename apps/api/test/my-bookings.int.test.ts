import { BookingStatus, moneyFromWire } from '@point/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { bookingAt } from './builders/bookings.js';
import { B3, S, type BookingWorld, bookingWorld, who } from './helpers/booking-create.js';

// add-staff-booking task 4.5 (tests first) — `GET /v1/me/bookings` (P3.BKG.03 · API-PERM-04 · P3-RULE-11 · AD-TODAY-04 ·
// owner #9): the caller's own bookings by business date, today's CANCELLED ones included, ordered by start. Clock:
// Monday 05/Oct/2026 10:00 AM MMT (window 05 – 19/Oct).
let w: BookingWorld;
beforeAll(async () => {
  w = await bookingWorld();
}, 120_000);
afterEach(() => w.reset());
afterAll(() => w.close());

const at = (day: string, time: string) => new Date(`2026-10-${day}T${time}:00+06:30`);
const haircut = [{ service: S.HAIRCUT, price: moneyFromWire(10000), minutes: 30 }];

/** Ko Aung's rows of the scenario, and Ko Min's one. */
async function scenario(): Promise<void> {
  const row = (status: number, startsAt: Date, employee: 'E004' | 'E005' = 'E004') =>
    bookingAt(w.prisma, {
      branch: B3,
      status: status as never,
      startsAt,
      employee,
      items: haircut,
    });
  await row(BookingStatus.BOOKED, at('05', '16:00'));
  await row(BookingStatus.BOOKED, at('06', '14:00'));
  await row(BookingStatus.BOOKED, at('19', '10:00'));
  await row(BookingStatus.CANCELLED, at('05', '11:00'));
  await row(BookingStatus.CANCELLED, at('06', '09:00'));
  await row(BookingStatus.BOOKED, at('06', '15:00'), 'E005');
}

const starts = (body: { items: { starts_at: string; status: number }[] }) =>
  body.items.map((item) => [item.starts_at.slice(0, 16), item.status]);

describe('a barber lists their own bookings without a code', () => {
  it('Scenario: Ko Aung’s next two weeks — today’s cancelled one first, the 06/Oct cancelled one out, Ko Min’s out', async () => {
    await scenario();
    const res = await w.get(who.aung, '/me/bookings');
    expect(res.status).toBe(200);
    expect(starts(res.body)).toStrictEqual([
      ['2026-10-05T11:00', 0],
      ['2026-10-05T16:00', 1],
      ['2026-10-06T14:00', 1],
      ['2026-10-19T10:00', 1],
    ]);
  });

  it('Scenario: one day — from=to=2026-10-06 gives his 2:00 PM booking only', async () => {
    await scenario();
    const res = await w.get(who.aung, '/me/bookings?from=2026-10-06&to=2026-10-06');
    expect(starts(res.body)).toStrictEqual([['2026-10-06T14:00', 1]]);
  });

  it('Scenario: cancelled only — status=0 gives the two cancelled bookings of 05/Oct and 06/Oct', async () => {
    await scenario();
    const res = await w.get(who.aung, '/me/bookings?status=0');
    expect(starts(res.body)).toStrictEqual([
      ['2026-10-05T11:00', 0],
      ['2026-10-06T09:00', 0],
    ]);
  });

  it('Scenario: a manager with no booking of her own — Ma Hnin gets []', async () => {
    await scenario();
    const res = await w.get(who.hnin, '/me/bookings');
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ items: [] });
  });

  it('a bad status is 400 and no session is 401', async () => {
    expect((await w.get(who.aung, '/me/bookings?status=')).status).toBe(400);
    expect((await w.get(null, '/me/bookings')).status).toBe(401);
  });
});
