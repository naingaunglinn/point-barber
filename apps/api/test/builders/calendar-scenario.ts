import { randomUUID } from 'node:crypto';

import { BookingStatus, DayPortion, LeaveStatus, businessDateOf, type Mmk } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { FixturePerson, SeededApp } from '../helpers/seeded.js';
import { insertShift } from '../helpers/schedule-shifts.js';
import { CancelActor, bookingAt, seedCancelReasons } from './bookings.js';
import { addCustomer, mmt } from './customers.js';
import { leaveRow } from './leaves.js';

// The calendar scenario rows of add-booking-calendar design "Scenario rows" (task 2.2 · spec-fixtures §10.2 and
// §10.6) — made by the tests that need them, never seeded. "Now" is 11:05 AM on Monday 05/Oct/2026.

const { B1, B3 } = FIXTURE_IDS.branches;
const { HAIRCUT, SHAVE, HAIR_WASH } = FIXTURE_IDS.services;
const E = FIXTURE_IDS.employees;

/** The scenario clock: Monday 05/Oct/2026, 11:05 AM Myanmar Time. */
export const CALENDAR_NOW = mmt('2026-10-05', '11:05');

/** The first and last date of the scenario window (shifts of §10.2). */
const WINDOW = { from: '2026-10-05', to: '2026-10-20' } as const;

const dates = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (
    let day = Date.parse(`${from}T00:00:00Z`);
    day <= Date.parse(`${to}T00:00:00Z`);
    day += 86_400_000
  ) {
    out.push(businessDateOf(new Date(day)));
  }
  return out;
};

/** The ids of the seven bookings, numbered as in design "Scenario rows". */
export interface CalendarWorld {
  readonly bookings: {
    readonly suKoAung: string;
    readonly phyoKoAungHome: string;
    readonly suZinB1: string;
    readonly phyoZin: string;
    readonly phyoMinCancelled: string;
    readonly suKoAungTuesday: string;
    readonly phyoHtetB1: string;
  };
  readonly leaves: { readonly koMinPending: string; readonly koAungApproved: string };
}

/** Archives the generated shifts of the window, then inserts the base shifts and the Monday 05/Oct variant. */
async function shifts(s: SeededApp): Promise<void> {
  await s.prisma.$executeRaw`
    UPDATE schedule_shifts SET archived_at = now()
    WHERE archived_at IS NULL AND shift_date BETWEEN ${WINDOW.from}::date AND ${WINDOW.to}::date`;
  const shift = (
    employee: FixturePerson,
    branch: string,
    date: string,
    start: string,
    end: string,
  ) => insertShift(s, { employee_id: E[employee], branch_id: branch, date, start, end, source: 1 });
  for (const date of dates(WINDOW.from, WINDOW.to)) {
    if (date === '2026-10-05') continue;
    await shift('E004', B3, date, '09:00', '21:00');
    await shift('E005', B3, date, '09:00', '21:00');
    await shift('E006', B1, date, '09:00', '21:00');
  }
  // The Monday variant replaces the base rows of that date.
  await shift('E004', B3, '2026-10-05', '09:00', '18:00');
  await shift('E005', B3, '2026-10-05', '12:00', '21:00');
  await shift('E001', B1, '2026-10-05', '09:00', '11:00');
  await shift('E001', B3, '2026-10-05', '12:00', '18:00');
  await shift('E006', B1, '2026-10-05', '09:00', '18:00');
}

/**
 * Shifts, the seven bookings with their items, the two leaves on the seeded Paid leave and the B3 closure of
 * 13/Oct (design "Scenario rows"). Prices are the fixture ones at B3.
 */
export async function calendarWorld(s: SeededApp): Promise<CalendarWorld> {
  await shifts(s);
  const prisma = s.prisma;
  const phyo = { id: await addCustomer(prisma, 'KO_PHYO'), name: 'Ko Phyo' };
  const reasons = await seedCancelReasons(prisma);
  const haircut = { service: HAIRCUT, price: 8_000n as Mmk, minutes: 30 };
  const shave = { service: SHAVE, price: 3_000n as Mmk, minutes: 15 };
  const wash = { service: HAIR_WASH, price: 2_000n as Mmk, minutes: 10 };
  const BOOKED = BookingStatus.BOOKED;

  const bookings = {
    suKoAung: await bookingAt(prisma, {
      branch: B3,
      status: BOOKED,
      startsAt: mmt('2026-10-05', '10:00'),
      employee: 'E004',
      items: [haircut, shave],
    }),
    // Online, at the customer's home: 30 minutes of travel each way (D-SCH-03).
    phyoKoAungHome: await bookingAt(prisma, {
      branch: B3,
      status: BOOKED,
      startsAt: mmt('2026-10-05', '14:00'),
      employee: 'E004',
      customer: phyo,
      channel: 1,
      items: [haircut],
      home: { address: 'No. 7, Test Lane, Yangon', transportFee: 3_000n as Mmk },
      block: { before: 30, after: 30 },
    }),
    suZinB1: await bookingAt(prisma, {
      branch: B1,
      status: BookingStatus.COMPLETED,
      startsAt: mmt('2026-10-05', '10:00'),
      employee: 'E001',
      items: [haircut],
    }),
    phyoZin: await bookingAt(prisma, {
      branch: B3,
      status: BOOKED,
      startsAt: mmt('2026-10-05', '13:00'),
      employee: 'E001',
      customer: phyo,
      items: [shave],
    }),
    phyoMinCancelled: await bookingAt(prisma, {
      branch: B3,
      status: BookingStatus.CANCELLED,
      startsAt: mmt('2026-10-05', '16:00'),
      employee: 'E005',
      customer: phyo,
      channel: 1,
      items: [haircut, wash],
      cancel: {
        reason: reasons.CHANGE,
        actor: CancelActor.CUSTOMER,
        at: mmt('2026-10-05', '09:00'),
      },
    }),
    suKoAungTuesday: await bookingAt(prisma, {
      branch: B3,
      status: BOOKED,
      startsAt: mmt('2026-10-06', '09:00'),
      employee: 'E004',
      items: [haircut],
    }),
    phyoHtetB1: await bookingAt(prisma, {
      branch: B1,
      status: BOOKED,
      startsAt: mmt('2026-10-05', '11:00'),
      employee: 'E006',
      customer: phyo,
      items: [haircut],
    }),
  };

  const leaves = {
    koMinPending: await leaveRow(prisma, {
      employee: 'E005',
      start: '2026-10-06',
      portion: DayPortion.AFTERNOON,
      status: LeaveStatus.PENDING,
    }),
    koAungApproved: await leaveRow(prisma, {
      employee: 'E004',
      start: '2026-10-07',
      portion: DayPortion.FULL,
      status: LeaveStatus.APPROVED,
    }),
  };

  await prisma.branch_closures.create({
    data: {
      id: randomUUID(),
      branch_id: B3,
      start_date: new Date('2026-10-13T00:00:00Z'),
      end_date: new Date('2026-10-13T00:00:00Z'),
      notice_mm: 'ဝန်ထမ်းပွဲအတွက် ပိတ်ပါတယ်',
      notice_en: 'Closed for a staff event',
      created_by_user_id: FIXTURE_IDS.users.E001,
    },
  });
  return { bookings, leaves };
}
