import { type LeaveAffectedBooking, LeaveStatus, moneyFromWire, plusDays } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { BookedBlocks } from '../src/modules/booking/bookings/booked-blocks.js';
import { affectedBookings } from '../src/modules/scheduling/leave/affected-bookings.rule.js';
import { coveredTime } from '../src/modules/scheduling/leave/leave-covered-time.rule.js';
import { bookingAt } from './builders/bookings.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-leave-requests task 3.6 — leave "A leave lists the bookings that fall inside its time" (P2-RULE-09 ·
// D-BKG-19 · AD-LV-02 · design D7): Ko Aung's BOOKED bookings read through the port `booking` implements, then
// `affectedBookings` over `coveredTime`. The fixture bookings of the spec: Ma Su 08/Oct 10:00 – 10:30 AM, Ko Phyo
// 2:00 – 2:45 PM (Haircut 30 + Shave 15), a CANCELLED one at 11:00, and on 09/Oct Ma Su 12:30 – 1:00 PM and Ko Phyo
// 1:00 – 1:30 PM. Cut-off 13:00.
let t: SeededApp;
const { B3 } = FIXTURE_IDS.branches;
const { HAIRCUT, SHAVE } = FIXTURE_IDS.services;
const KO_PHYO = { id: FIXTURE_IDS.customers.MA_SU, name: 'Ko Phyo' };
const mmk = (amount: number) => moneyFromWire(amount);
const at = (local: string) => new Date(`${local}+06:30`);

beforeAll(async () => {
  t = await startSeededApp({ now: at('2026-10-05T09:30:00') });
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  // hard-delete: CG-TEST-09 — every test builds the bookings it reads (items first: they reference bookings)
  await t.prisma.booking_items.deleteMany();
  // hard-delete: CG-TEST-09 — the bookings of the previous test
  await t.prisma.bookings.deleteMany();
});

async function seedEightOct() {
  const suId = await bookingAt(t.prisma, {
    branch: B3,
    status: 1,
    startsAt: at('2026-10-08T10:00:00'),
  });
  const phyoId = await bookingAt(t.prisma, {
    branch: B3,
    status: 1,
    startsAt: at('2026-10-08T14:00:00'),
    customer: KO_PHYO,
    items: [
      { service: HAIRCUT, price: mmk(10000), minutes: 30 },
      { service: SHAVE, price: mmk(5000), minutes: 15 },
    ],
  });
  await bookingAt(t.prisma, { branch: B3, status: 0, startsAt: at('2026-10-08T11:00:00') });
  return { suId, phyoId };
}

/** What the create / read of a leave will do (D7): the port's rows for the dates ± 1, over the covered time. */
async function affected(
  start: string,
  end: string,
  portion: number,
  status: number = LeaveStatus.PENDING,
): Promise<LeaveAffectedBooking[]> {
  const day = (offset: number, date: string) => plusDays(date, offset);
  const dates: string[] = [];
  for (let d = day(-1, start); d <= day(1, end); d = day(1, d)) dates.push(d);
  const rows = await t.app
    .get(BookedBlocks)
    .forEmployeeDates(t.prisma, { employee_id: FIXTURE_IDS.employees.E004, dates });
  return affectedBookings(
    rows,
    coveredTime({ start_date: start, end_date: end, day_portion: portion, status }, '13:00'),
  );
}

describe('add-leave-requests · leave · A leave lists the bookings that fall inside its time', () => {
  it('Scenario: A full day with two bookings — the CANCELLED one is not listed', async () => {
    const { suId, phyoId } = await seedEightOct();
    expect(await affected('2026-10-08', '2026-10-08', 1)).toStrictEqual([
      {
        booking_id: suId,
        branch_id: B3,
        starts_at: '2026-10-08T10:00:00+06:30',
        ends_at: '2026-10-08T10:30:00+06:30',
        customer_name: 'Ma Su',
        status: 1,
      },
      {
        booking_id: phyoId,
        branch_id: B3,
        starts_at: '2026-10-08T14:00:00+06:30',
        ends_at: '2026-10-08T14:45:00+06:30',
        customer_name: 'Ko Phyo',
        status: 1,
      },
    ]);
  });

  it('Scenario: The cut-off boundary — Ma Su’s block ends at 13:00, Ko Phyo’s starts there', async () => {
    const su = await bookingAt(t.prisma, {
      branch: B3,
      status: 1,
      startsAt: at('2026-10-09T12:30:00'),
    });
    const phyo = await bookingAt(t.prisma, {
      branch: B3,
      status: 1,
      startsAt: at('2026-10-09T13:00:00'),
      customer: KO_PHYO,
    });
    expect(
      (await affected('2026-10-09', '2026-10-09', 2)).map((item) => item.booking_id),
    ).toStrictEqual([su]);
    expect(
      (await affected('2026-10-09', '2026-10-09', 3)).map((item) => item.booking_id),
    ).toStrictEqual([phyo]);
  });

  it('a booking just before midnight whose block runs past it is found through the day either side', async () => {
    const late = await bookingAt(t.prisma, {
      branch: B3,
      status: 1,
      startsAt: at('2026-10-07T23:50:00'),
    });
    expect(
      (await affected('2026-10-08', '2026-10-08', 1)).map((item) => item.booking_id),
    ).toStrictEqual([late]);
  });

  it('Scenario: A rejected leave covers nothing and lists nothing', async () => {
    await seedEightOct();
    expect(await affected('2026-10-08', '2026-10-08', 1, LeaveStatus.REJECTED)).toStrictEqual([]);
    expect(await affected('2026-10-08', '2026-10-08', 1, LeaveStatus.CANCELLED)).toStrictEqual([]);
  });

  it('Scenario: A booking that slips in later shows up in the next read (R2)', async () => {
    const { suId, phyoId } = await seedEightOct();
    const slipped = await bookingAt(t.prisma, {
      branch: B3,
      status: 1,
      startsAt: at('2026-10-08T16:00:00'),
    });
    expect(
      (await affected('2026-10-08', '2026-10-08', 1)).map((item) => item.booking_id),
    ).toStrictEqual([suId, phyoId, slipped]);
  });
});
