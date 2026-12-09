import type { Mmk } from '@point/shared';
import { BookingStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { CancelActor, bookingAt, seedCancelReasons } from './bookings.js';
import { addCustomer, mmt } from './customers.js';

// add-booking-config-warnings design D9 — the booking rows of the scenarios, made by the tests that need them and
// never seeded. "Now" is Monday 05/Oct/2026 10:00 AM MMT. BK-SU and BK-PHYO are the §10.5 rows; the others are the
// rows of the design's table. Whole MMK.

const { branches, services, hairColour } = FIXTURE_IDS;
const kyats = (amount: number): Mmk => BigInt(amount) as Mmk;

export interface ConfigRows {
  readonly SU: string;
  readonly PHYO: string;
  readonly LATE: string;
  readonly COL: string;
  readonly B1: string;
  readonly B2: string;
  readonly CXL: string;
  readonly D07: string;
  readonly HOME: string;
}

/** The nine bookings of design D9; returns their ids. */
export async function configRows(prisma: PrismaService): Promise<ConfigRows> {
  const phyo = await addCustomer(prisma, 'KO_PHYO');
  const koPhyo = { id: phyo, name: 'Ko Phyo' };
  const reasons = await seedCancelReasons(prisma);
  const haircut = (price: number, minutes = 30) => ({
    service: services.HAIRCUT,
    price: kyats(price),
    minutes,
  });
  const book = BookingStatus.BOOKED;
  return {
    SU: await bookingAt(prisma, {
      branch: branches.B3,
      status: book,
      startsAt: mmt('2026-10-05', '14:00'),
      employee: 'E004',
      items: [haircut(10_000)],
    }),
    PHYO: await bookingAt(prisma, {
      branch: branches.B3,
      status: book,
      startsAt: mmt('2026-10-05', '16:00'),
      employee: 'E005',
      customer: koPhyo,
      items: [haircut(8_000), { service: services.SHAVE, price: kyats(3_000), minutes: 15 }],
    }),
    LATE: await bookingAt(prisma, {
      branch: branches.B3,
      status: book,
      startsAt: mmt('2026-10-05', '09:00'),
      employee: 'E005',
      items: [{ service: services.SHAVE, price: kyats(3_000), minutes: 15 }],
    }),
    COL: await bookingAt(prisma, {
      branch: branches.B3,
      status: book,
      startsAt: mmt('2026-10-06', '10:00'),
      employee: 'E005',
      customer: koPhyo,
      items: [
        {
          service: services.HAIR_COLOUR,
          price: kyats(28_000),
          minutes: 90,
          variant: hairColour.variants.BROWN_SHORT,
        },
      ],
    }),
    B1: await bookingAt(prisma, {
      branch: branches.B1,
      status: book,
      startsAt: mmt('2026-10-06', '11:00'),
      employee: 'E006',
      customer: koPhyo,
      items: [haircut(6_000)],
    }),
    B2: await bookingAt(prisma, {
      branch: branches.B2,
      status: book,
      startsAt: mmt('2026-10-06', '15:00'),
      employee: 'E007',
      items: [haircut(7_000)],
    }),
    CXL: await bookingAt(prisma, {
      branch: branches.B3,
      status: BookingStatus.CANCELLED,
      startsAt: mmt('2026-10-06', '09:00'),
      employee: 'E004',
      items: [haircut(10_000)],
      cancel: { reason: reasons.CHANGE, actor: CancelActor.STAFF, by: 'E001' },
    }),
    D07: await bookingAt(prisma, {
      branch: branches.B3,
      status: book,
      startsAt: mmt('2026-10-07', '14:00'),
      employee: 'E005',
      items: [haircut(8_000)],
    }),
    HOME: await bookingAt(prisma, {
      branch: branches.B3,
      status: book,
      startsAt: mmt('2026-10-08', '10:00'),
      employee: 'E004',
      customer: koPhyo,
      items: [haircut(8_000)],
      home: { address: 'No. 12, Yankin Road', transportFee: kyats(6_000) },
    }),
  };
}

/** The ids of a warning's items, in order. */
export const idsOf = (
  warning: { items?: readonly Record<string, unknown>[] } | undefined,
): unknown[] => (warning?.items ?? []).map((item) => item['booking_id']);
