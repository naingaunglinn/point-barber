import { Injectable } from '@nestjs/common';
import { BookingStatus, businessDateOf } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { CatalogueBooking } from '../../catalog/index.js';

// The BOOKED bookings that hold a service or a variant (add-booking-config-warnings design D1 · owner BW1 ★):
// the reads behind `CatalogueBookingsPort`. One statement each — the bookings of the window with their items —
// ordered by `starts_at`, then id; they lock nothing and write nothing (D-BKG-19 · D-SVC-04).

const SELECT = {
  id: true,
  booked_employee_id: true,
  branch_id: true,
  location_type: true,
  business_date: true,
  starts_at: true,
  ends_at: true,
  booking_items: {
    orderBy: { sort_order: 'asc' },
    select: { service_id: true, service_variant_id: true },
  },
} as const;

const dayOf = (from: string): Date => new Date(`${from}T00:00:00Z`);

@Injectable()
export class CatalogueBookingsRepository {
  async holdingService(
    db: Tx,
    query: {
      service_id: string;
      from: string;
      branch_ids?: readonly string[];
      employee_ids?: readonly string[];
      take: number;
    },
  ): Promise<CatalogueBooking[]> {
    const rows = await db.bookings.findMany({
      where: {
        status: BookingStatus.BOOKED,
        business_date: { gte: dayOf(query.from) },
        ...(query.branch_ids === undefined ? {} : { branch_id: { in: [...query.branch_ids] } }),
        ...(query.employee_ids === undefined
          ? {}
          : { booked_employee_id: { in: [...query.employee_ids] } }),
        booking_items: { some: { service_id: query.service_id } },
      },
      orderBy: [{ starts_at: 'asc' }, { id: 'asc' }],
      take: query.take,
      select: SELECT,
    });
    return rows.map(toBooking);
  }

  async holdingVariants(
    db: Tx,
    query: { variant_ids: readonly string[]; from: string; take: number },
  ): Promise<CatalogueBooking[]> {
    if (query.variant_ids.length === 0) return [];
    const rows = await db.bookings.findMany({
      where: {
        status: BookingStatus.BOOKED,
        business_date: { gte: dayOf(query.from) },
        booking_items: { some: { service_variant_id: { in: [...query.variant_ids] } } },
      },
      orderBy: [{ starts_at: 'asc' }, { id: 'asc' }],
      take: query.take,
      select: SELECT,
    });
    return rows.map(toBooking);
  }
}

function toBooking(row: {
  id: string;
  booked_employee_id: string;
  branch_id: string;
  location_type: number;
  business_date: Date;
  starts_at: Date;
  ends_at: Date;
  booking_items: { service_id: string; service_variant_id: string | null }[];
}): CatalogueBooking {
  return {
    booking_id: row.id,
    employee_id: row.booked_employee_id,
    branch_id: row.branch_id,
    location_type: row.location_type,
    business_date: businessDateOf(row.business_date),
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    items: row.booking_items,
  };
}
