import { BookingStatus, type Mmk, bookingListPageSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { at } from './builders/booking-list.js';
import { bookingAt } from './builders/bookings.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';

// add-booking-list task 2.4 — the dates of P3.BKG.01 (spec "The bookings list covers today and the booking
// window unless dates are sent" · D-PLT-15 · CG-TIME-03 · API-DATA-03). Monday 05/Oct/2026 11:05 AM MMT, window
// 14 days: the default range is 05/Oct – 19/Oct. Rows: today, the day after, the edge of the window at 11:30 PM
// and at 12:00 AM (the second written by the builder although the create would refuse it), the last day of a
// 7-day window and the day after it, and yesterday's completed booking.
const { branches, customers, services } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T11:05:00+06:30');
const price = 8_000n as Mmk;

let s: SeededApp;
const cookies = new Map<FixturePerson, string>();
const made = new Map<string, string>();

async function make(
  key: string,
  day: string,
  time: string,
  status: BookingStatus,
  employee: 'E004' | 'E005',
) {
  made.set(
    key,
    await bookingAt(s.prisma, {
      branch: branches.B3,
      status,
      startsAt: at(day, time),
      employee,
      customer: { id: customers.MA_SU, name: 'Ma Su' },
      items: [{ service: services.HAIRCUT, price, minutes: 30 }],
    }),
  );
}

beforeAll(async () => {
  s = await seededApp(NOW);
  cookies.set('E002', (await s.signIn('E002')).cookie);
  await make('yesterday', '04', '10:00', BookingStatus.COMPLETED, 'E004');
  await make('today', '05', '15:00', BookingStatus.BOOKED, 'E004');
  await make('06', '06', '09:00', BookingStatus.BOOKED, 'E004');
  await make('12', '12', '10:00', BookingStatus.BOOKED, 'E004');
  await make('13', '13', '10:00', BookingStatus.BOOKED, 'E004');
  await make('19 late', '19', '23:30', BookingStatus.BOOKED, 'E005');
  await make('20 midnight', '20', '00:00', BookingStatus.BOOKED, 'E005');
}, 60_000);
afterAll(() => s.close());

const get = (query = '') =>
  s.http.get(`/api/v1/bookings${query}`).set('Cookie', cookies.get('E002') ?? '');
async function keys(query = ''): Promise<string[]> {
  const res = await get(query);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const page = bookingListPageSchema.parse(res.body);
  const byId = new Map([...made].map(([key, id]) => [id, key]));
  expect(page.total).toBe(page.items.length);
  return page.items.map((item) => byId.get(item.id) ?? item.id);
}
const field = z.array(z.object({ field: z.string(), code: z.string() }).loose());

describe('add-booking-list · booking · The bookings list covers today and the booking window unless dates are sent', () => {
  it('Scenario: The default range ends on the window’s last day — 19/Oct 11:30 PM is in, 20/Oct 12:00 AM is out', async () => {
    expect(await keys()).toStrictEqual(['today', '06', '12', '13', '19 late']);
  });

  it('Scenario: Yesterday is outside the default and alone in its own range', async () => {
    expect(await keys()).not.toContain('yesterday');
    expect(await keys('?from=2026-10-04&to=2026-10-04')).toStrictEqual(['yesterday']);
  });

  it('Scenario: Only a start is sent — the range is that day to the default end', async () => {
    expect(await keys('?from=2026-10-06')).toStrictEqual(['06', '12', '13', '19 late']);
  });

  it('Scenario: Only an end is sent — the range starts today', async () => {
    expect(await keys('?to=2026-10-06')).toStrictEqual(['today', '06']);
  });

  it('Scenario: Both ends are included, and a past range is accepted', async () => {
    expect(await keys('?from=2026-10-05&to=2026-10-05')).toStrictEqual(['today']);
    expect(await keys('?from=2026-10-04&to=2026-10-06')).toStrictEqual([
      'yesterday',
      'today',
      '06',
    ]);
    expect(await keys('?from=2026-09-01&to=2026-09-30')).toStrictEqual([]);
  });

  it('Scenario: A start after the end — sent, or after the default end — is 400 on to', async () => {
    for (const query of ['?from=2026-10-10&to=2026-10-09', '?from=2026-10-25']) {
      const res = await get(query);
      expect([res.status, res.body.code, field.parse(res.body.errors)[0]?.field]).toStrictEqual([
        400,
        'validation',
        'to',
      ]);
    }
  });

  it('Scenario: A shorter window moves the default end — window 7 ends on 12/Oct', async () => {
    await storeSetting(s, 'booking.advance_window_days', 7);
    expect(await keys()).toStrictEqual(['today', '06', '12']);
    // An end that is sent is the caller's, whatever the window.
    expect(await keys('?to=2026-10-13')).toStrictEqual(['today', '06', '12', '13']);
  });
});
