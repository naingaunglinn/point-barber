import { BookingStatus, type Mmk, type StatusCode } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { bookingAt } from '../builders/bookings.js';
import type { FixturePerson } from './seeded.js';

// add-booking-visit-start — the bookings of the START scenarios (spec visits "Scenarios run on Monday
// 05/Oct/2026"): BK-SU (Ma Su · Ko Aung · B3 · Haircut 10,000) and BK-PHYO (Ko Min · Haircut 8,000 +
// Shave 3,000) are built per scenario in a free half-hour of 05/Oct, because `bookings_no_overlap`
// refuses two bookings of one barber at one time and the tests do not delete rows.

const { branches, services } = FIXTURE_IDS;

const DAY_START = Date.parse('2026-10-05T00:00:00+06:30');
const HALF_HOUR = 30 * 60_000;
let slot = 0;

/** The next free half-hour of 05/Oct/2026 (MMT); 47 per test file. */
export function nextSlot(): Date {
  slot += 1;
  if (slot > 47) throw new Error('no free half-hour left on 05/Oct');
  return new Date(DAY_START + slot * HALF_HOUR);
}

export interface BookedSpec {
  readonly employee?: FixturePerson;
  readonly branch?: string;
  readonly status?: StatusCode<'bookings'>;
  readonly startsAt?: Date;
  readonly items?: readonly { service: string; price: number; minutes: number }[];
}

/** BK-SU by default: Ma Su, Ko Aung, B3, Haircut 10,000, BOOKED. */
export function booked(prisma: PrismaService, spec: BookedSpec = {}): Promise<string> {
  return bookingAt(prisma, {
    branch: spec.branch ?? branches.B3,
    status: spec.status ?? BookingStatus.BOOKED,
    startsAt: spec.startsAt ?? nextSlot(),
    employee: spec.employee ?? 'E004',
    items: (spec.items ?? [{ service: services.HAIRCUT, price: 10_000, minutes: 15 }]).map(
      (item) => ({ ...item, price: BigInt(item.price) as Mmk }),
    ),
  });
}

/** BK-PHYO: Ko Min, Haircut 8,000 + Shave 3,000. */
export function bookedForMin(prisma: PrismaService, spec: BookedSpec = {}): Promise<string> {
  return booked(prisma, {
    employee: 'E005',
    items: [
      { service: services.HAIRCUT, price: 8_000, minutes: 15 },
      { service: services.SHAVE, price: 3_000, minutes: 15 },
    ],
    ...spec,
  });
}
