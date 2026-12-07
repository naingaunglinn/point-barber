import { randomUUID } from 'node:crypto';

import { AuditSource, BookingStatus, type Mmk } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { CancelActor, bookingAt, seedCancelReasons } from './bookings.js';
import { addCustomer } from './customers.js';
import { mmt } from './report-scenario.js';

// add-reports-operations task 1.7 (design "Scenario rows" — bookings) — rows BK0 – BK6 written directly, with the
// `booking.reschedule` audit row of BK5, so the report ⑨ tests start from the figures of the design: B3 on 05/Oct
// 5 bookings (BK1 – BK5), 2 online, 3 by staff, 2 completed, 2 cancelled (customer 1, timer 1), 1 no-show, 1
// reschedule; BK0 on 04/Oct; BK6 on 08/Oct. Customers Ma Su (fixture), Ko Phyo (row 66's sales scenario) and Ma Hla
// (made here). Test data only, never seeded. The visits of S1, S2 and S4 that the design names for BK0 – BK2 belong
// to the customer members of ⑨ (task 3.3) and are not needed by the booking members.

const { branches, users, customers, services } = FIXTURE_IDS;
const { B3 } = branches;
const MA_HLA = { name: 'Ma Hla', phone: '09 4400 5566', phone_normalized: '+95944005566' } as const;

/** The phone numbers of the scenario customers — what no row of ⑨ may hold. */
export const SCENARIO_PHONES = ['+95977123456', '+95945001122', MA_HLA.phone_normalized] as const;

export interface BookingScenario {
  /** BK0 – BK6 by number. */
  readonly bk: readonly [string, string, string, string, string, string, string];
}

async function customerOf(
  prisma: PrismaService,
  phone: string,
  make: () => Promise<string>,
): Promise<string> {
  const found = await prisma.customers.findFirst({
    where: { phone_normalized: phone },
    select: { id: true },
  });
  return found?.id ?? (await make());
}

/** BK0 – BK6 at B3 and the audit row of BK5's move (03/Oct, Ma Hnin, from 04/Oct 5:30 PM). */
export async function seedBookingScenario(prisma: PrismaService): Promise<BookingScenario> {
  const company = await prisma.companies.findFirstOrThrow({ select: { id: true } });
  const koPhyo = await customerOf(prisma, '+95945001122', () => addCustomer(prisma, 'KO_PHYO'));
  const maHla = await customerOf(prisma, MA_HLA.phone_normalized, async () => {
    const id = randomUUID();
    await prisma.customers.create({ data: { id, company_id: company.id, ...MA_HLA } });
    return id;
  });
  const reasons = await seedCancelReasons(prisma);
  const maSu = { id: customers.MA_SU, name: 'Ma Su' };
  const haircut = (price: bigint) => ({
    service: services.HAIRCUT,
    price: price as Mmk,
    minutes: 30,
  });
  const base = { branch: B3 } as const;

  const bk0 = await bookingAt(prisma, {
    ...base,
    status: BookingStatus.COMPLETED,
    startsAt: mmt('2026-10-04', '15:00'),
    employee: 'E005',
    customer: maSu,
  });
  const bk1 = await bookingAt(prisma, {
    ...base,
    status: BookingStatus.COMPLETED,
    startsAt: mmt('2026-10-05', '10:00'),
    employee: 'E004',
    customer: maSu,
    items: [haircut(10_000n)],
  });
  const bk2 = await bookingAt(prisma, {
    ...base,
    status: BookingStatus.COMPLETED,
    startsAt: mmt('2026-10-05', '13:00'),
    employee: 'E004',
    customer: { id: koPhyo, name: 'Ko Phyo' },
    channel: 1,
  });
  const bk3 = await bookingAt(prisma, {
    ...base,
    status: BookingStatus.CANCELLED,
    startsAt: mmt('2026-10-05', '15:00'),
    employee: 'E005',
    customer: { id: maHla, name: MA_HLA.name },
    channel: 1,
    cancel: {
      reason: reasons.CHANGE,
      actor: CancelActor.CUSTOMER,
      at: mmt('2026-10-05', '11:00'),
    },
  });
  const bk4 = await bookingAt(prisma, {
    ...base,
    status: BookingStatus.CANCELLED,
    startsAt: mmt('2026-10-05', '16:00'),
    employee: 'E005',
    customer: { id: maHla, name: MA_HLA.name },
    cancel: {
      reason: reasons.NO_SHOW,
      actor: CancelActor.SYSTEM,
      at: mmt('2026-10-05', '16:40'),
    },
  });
  const bk5 = await bookingAt(prisma, {
    ...base,
    status: BookingStatus.BOOKED,
    startsAt: mmt('2026-10-05', '17:30'),
    employee: 'E004',
    customer: maSu,
    items: [haircut(8_000n)],
    home: { address: 'No. 12, Ocean Road', transportFee: 2_000n as Mmk },
  });
  const bk6 = await bookingAt(prisma, {
    ...base,
    status: BookingStatus.BOOKED,
    startsAt: mmt('2026-10-08', '10:00'),
    employee: 'E004',
    customer: maSu,
    channel: 1,
  });

  // BK5 moved on 03/Oct by Ma Hnin from 04/Oct 5:30 PM (audit row of P3.BKG.08).
  await prisma.audit_events.create({
    data: {
      id: randomUUID(),
      occurred_at: mmt('2026-10-03', '10:00'),
      actor_user_id: users.E002,
      source: AuditSource.APP,
      action: 'booking.reschedule',
      entity_type: 'bookings',
      entity_id: bk5,
      branch_id: B3,
      before_data: { starts_at: mmt('2026-10-04', '17:30').toISOString() },
      after_data: { starts_at: mmt('2026-10-05', '17:30').toISOString() },
    },
  });
  return { bk: [bk0, bk1, bk2, bk3, bk4, bk5, bk6] };
}
