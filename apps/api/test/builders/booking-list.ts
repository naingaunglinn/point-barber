import { BookingStatus, type Mmk } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { bookingAt } from './bookings.js';
import { addCustomer } from './customers.js';

// add-booking-list design "Scenario rows" · spec-fixtures §10.6 / §10.7 — the calendar rows as a builder set of
// their own (never seeded; row (2) and BK-SU would overlap for Ko Aung). "Now" is 11:05 AM on Monday 05/Oct/2026.
// Ma Su exists in the fixture (`09 7712 3456`); Ko Phyo (`09 4500 1122`) is added here.

const { branches, services, customers } = FIXTURE_IDS;
const money = (amount: number): Mmk => BigInt(amount) as Mmk;
export const at = (day: string, time: string): Date => new Date(`2026-10-${day}T${time}:00+06:30`);

export interface CalendarRows {
  /** The rows by their number in §10.6 (the ids). */
  readonly row: Readonly<Record<1 | 2 | 3 | 4 | 5 | 6 | 7, string>>;
  readonly phyo: { readonly id: string; readonly name: string };
}

/**
 * Rows (1) – (7) of §10.6 with the values the list scenarios state: (1) Haircut 10,000 + Shave 3,000 · (2) Haircut
 * 8,000 at home with a 6,000 transport fee · (4) Shave 3,000 · (5) Haircut 8,000 + Hair wash 2,000 · (6) Haircut
 * 10,000 made under the name `Mg Mg` on Ma Su's phone · (3) and (7) at B1.
 */
export async function calendarRows(prisma: PrismaService): Promise<CalendarRows> {
  const phyo = { id: await addCustomer(prisma, 'KO_PHYO'), name: 'Ko Phyo' };
  const suMa = { id: customers.MA_SU, name: 'Ma Su' };
  const item = (service: string, price: number, minutes: number) => ({
    service,
    price: money(price),
    minutes,
  });
  const row1 = await bookingAt(prisma, {
    branch: branches.B3,
    status: BookingStatus.BOOKED,
    startsAt: at('05', '10:00'),
    employee: 'E004',
    customer: suMa,
    items: [item(services.HAIRCUT, 10_000, 30), item(services.SHAVE, 3_000, 15)],
  });
  const row2 = await bookingAt(prisma, {
    branch: branches.B3,
    status: BookingStatus.BOOKED,
    startsAt: at('05', '14:00'),
    employee: 'E004',
    customer: phyo,
    channel: 1,
    items: [item(services.HAIRCUT, 8_000, 30)],
    home: { address: 'No. 7, Test Lane, Yangon', transportFee: money(6_000) },
  });
  const row3 = await bookingAt(prisma, {
    branch: branches.B1,
    status: BookingStatus.COMPLETED,
    startsAt: at('05', '10:00'),
    employee: 'E001',
    customer: suMa,
    items: [item(services.HAIRCUT, 6_000, 30)],
  });
  const row4 = await bookingAt(prisma, {
    branch: branches.B3,
    status: BookingStatus.BOOKED,
    startsAt: at('05', '13:00'),
    employee: 'E001',
    customer: phyo,
    items: [item(services.SHAVE, 3_000, 15)],
  });
  const row5 = await bookingAt(prisma, {
    branch: branches.B3,
    status: BookingStatus.CANCELLED,
    startsAt: at('05', '16:00'),
    employee: 'E005',
    customer: phyo,
    channel: 1,
    items: [item(services.HAIRCUT, 8_000, 30), item(services.HAIR_WASH, 2_000, 10)],
  });
  const row6 = await bookingAt(prisma, {
    branch: branches.B3,
    status: BookingStatus.BOOKED,
    startsAt: at('06', '09:00'),
    employee: 'E004',
    customer: { id: customers.MA_SU, name: 'Mg Mg' },
    items: [item(services.HAIRCUT, 10_000, 30)],
  });
  const row7 = await bookingAt(prisma, {
    branch: branches.B1,
    status: BookingStatus.BOOKED,
    startsAt: at('05', '11:00'),
    employee: 'E006',
    customer: phyo,
    items: [item(services.HAIRCUT, 6_000, 30)],
  });
  return { row: { 1: row1, 2: row2, 3: row3, 4: row4, 5: row5, 6: row6, 7: row7 }, phyo };
}
