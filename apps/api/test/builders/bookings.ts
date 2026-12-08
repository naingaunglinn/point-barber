import { randomUUID } from 'node:crypto';

import {
  BookingCancelActor,
  BookingChannel,
  BookingStatus,
  type Mmk,
  type StatusCode,
  businessDateOf,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import type { Tx } from '../../src/common/database/transaction-runner.js';
import type { FixturePerson } from '../helpers/seeded.js';

// Bookings written directly, because no booking endpoint exists yet (add-branch-management design D11;
// add-customer-management task 2.1 · design D13). Test data only.

const { users, employees, customers } = FIXTURE_IDS;

/** Booking channel 2 STAFF (DB Part 3 bookings_channel_chk). */
const STAFF_CHANNEL = BookingChannel.STAFF;

/**
 * `cancelled_by_actor` (DB Part 3 bookings_cancel_actor_chk): the link, staff, the no-show timer — the one
 * constant of `@point/shared` (add-staff-booking task 1.4), kept under the builder's old name.
 */
export const CancelActor = BookingCancelActor;
export type CancelActor = BookingCancelActor;

/** The four reasons of the base seed (DB Part 3 F-BK-17), keyed by their part in the scenarios. */
export interface CancelReasons {
  readonly CHANGE: string;
  readonly BARBER: string;
  readonly NO_SHOW: string;
  readonly OTHER: string;
}

const PRESETS = [
  ['CHANGE', 'Customer ပြောင်းချင်', 'Customer wants to change', 1, null, false],
  ['BARBER', 'Barber မအား', 'Barber not available', 2, null, false],
  ['NO_SHOW', 'Customer မလာ', 'Customer no-show', 3, 1, false],
  ['OTHER', 'Other', 'Other', 4, null, true],
] as const;

/**
 * The company's seed cancel reasons: the four rows of the base seed (add-booking-cancel-reasons,
 * merged), found by their Myanmar names; a test database without the seed gets them inserted.
 */
export async function seedCancelReasons(prisma: PrismaService | Tx): Promise<CancelReasons> {
  const company = await prisma.companies.findFirstOrThrow({ select: { id: true } });
  const ids = new Map<string, string>();
  for (const [key, name_mm, name_en, sort_order, system_code, requires_note] of PRESETS) {
    const found = await prisma.booking_cancel_reasons.findFirst({
      where: { company_id: company.id, name_mm, archived_at: null },
      select: { id: true },
    });
    const id = found?.id ?? randomUUID();
    if (found === null) {
      await prisma.booking_cancel_reasons.create({
        data: {
          id,
          company_id: company.id,
          name_mm,
          name_en,
          sort_order,
          system_code,
          requires_note,
        },
      });
    }
    ids.set(key, id);
  }
  const of = (key: keyof CancelReasons): string => ids.get(key) ?? '';
  return { CHANGE: of('CHANGE'), BARBER: of('BARBER'), NO_SHOW: of('NO_SHOW'), OTHER: of('OTHER') };
}

export interface BookingSpec {
  readonly branch: string;
  readonly status: StatusCode<'bookings'>;
  readonly startsAt: Date;
  /** Ko Aung unless given. */
  readonly employee?: FixturePerson;
  /** Ma Su unless given. */
  readonly customer?: { readonly id: string; readonly name: string };
  /** The booked services in `sort_order`; none = a 30-minute booking without items. */
  readonly items?: readonly {
    readonly service: string;
    readonly price: Mmk;
    readonly minutes: number;
    /** The option combination of an OPTIONS service (add-booking-config-warnings). */
    readonly variant?: string;
  }[];
  /** A CANCELLED booking's reason and actor; the CHANGE reason by U Kyaw Zin unless given. */
  readonly cancel?: {
    readonly reason: string;
    readonly actor: CancelActor;
    readonly by?: FixturePerson;
    /** When it was cancelled; the booking's start unless given. */
    readonly at?: Date;
  };
  /** 1 ONLINE (no entering user) or 2 STAFF (entered by U Kyaw Zin); STAFF unless given. */
  readonly channel?: 1 | 2;
  /** A HOME booking (location 2) with its address and transport fee (DB Part 3 `bookings_home_chk`); a shop booking unless given. */
  readonly home?: { readonly address: string; readonly transportFee: Mmk };
  /** Minutes of block before the start and after the end (the travel of a home booking, a buffer); none unless given. */
  readonly block?: { readonly before: number; readonly after: number };
}

/** One booking (with its items), entered by U Kyaw Zin; a CANCELLED one carries its cancel fields. */
export async function bookingAt(prisma: PrismaService | Tx, spec: BookingSpec): Promise<string> {
  const id = randomUUID();
  const minutes = (spec.items ?? []).reduce((sum, item) => sum + item.minutes, 0);
  const endsAt = new Date(spec.startsAt.getTime() + (minutes === 0 ? 30 : minutes) * 60_000);
  const customer = spec.customer ?? { id: customers.MA_SU, name: 'Ma Su' };
  const cancel: BookingSpec['cancel'] =
    spec.status === BookingStatus.CANCELLED
      ? (spec.cancel ?? {
          reason: (await seedCancelReasons(prisma)).CHANGE,
          actor: CancelActor.STAFF,
          by: 'E001',
        })
      : undefined;
  await prisma.bookings.create({
    data: {
      id,
      branch_id: spec.branch,
      customer_id: customer.id,
      customer_name: customer.name,
      booked_employee_id: employees[spec.employee ?? 'E004'],
      channel: spec.channel ?? STAFF_CHANNEL,
      created_by_user_id: (spec.channel ?? STAFF_CHANNEL) === STAFF_CHANNEL ? users.E001 : null,
      ...(spec.home === undefined
        ? {}
        : {
            location_type: 2,
            home_address: spec.home.address,
            transport_fee_amount: spec.home.transportFee,
          }),
      starts_at: spec.startsAt,
      ends_at: endsAt,
      block_starts_at: new Date(spec.startsAt.getTime() - (spec.block?.before ?? 0) * 60_000),
      block_ends_at: new Date(endsAt.getTime() + (spec.block?.after ?? 0) * 60_000),
      business_date: new Date(`${businessDateOf(spec.startsAt)}T00:00:00Z`),
      status: spec.status,
      manage_token_hash: `test-${id}`,
      ...(cancel === undefined
        ? {}
        : {
            cancelled_at: cancel.at ?? spec.startsAt,
            cancel_reason_id: cancel.reason,
            cancelled_by_actor: cancel.actor,
            cancelled_by_user_id: cancel.by === undefined ? null : users[cancel.by],
          }),
      booking_items: {
        create: (spec.items ?? []).map((item, index) => ({
          id: randomUUID(),
          sort_order: index + 1,
          service_id: item.service,
          ...(item.variant === undefined ? {} : { service_variant_id: item.variant }),
          unit_price_amount: item.price,
          duration_minutes: item.minutes,
        })),
      },
    },
  });
  return id;
}

/** Cancels a booking (status 0 with its cancel fields — the CHANGE reason, by U Kyaw Zin). */
export async function cancelBooking(prisma: PrismaService, id: string, at: Date): Promise<void> {
  await prisma.bookings.update({
    where: { id },
    data: {
      status: BookingStatus.CANCELLED,
      cancelled_at: at,
      cancel_reason_id: (await seedCancelReasons(prisma)).CHANGE,
      cancelled_by_actor: CancelActor.STAFF,
      cancelled_by_user_id: users.E001,
    },
  });
}
