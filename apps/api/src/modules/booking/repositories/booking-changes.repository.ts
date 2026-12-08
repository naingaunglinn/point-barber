import { Injectable } from '@nestjs/common';
import type { Mmk } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The booking a reschedule or its preview plans from (add-booking-reschedule-cancel design D3 · D5): the row and its
// items in `sort_order`, with the snapshot of each item. `booking` is the only module that reads or writes these
// tables (ADR-001 rule 1).

export interface ChangeItem {
  readonly id: string;
  readonly sort_order: number;
  readonly service_id: string;
  readonly service_variant_id: string | null;
  readonly unit_price: Mmk;
  readonly duration_minutes: number;
  readonly buffer_minutes: number;
}

export interface ChangeBooking {
  readonly id: string;
  readonly branch_id: string;
  readonly booked_employee_id: string;
  readonly location_type: number;
  readonly home_address: string | null;
  readonly home_address_note: string | null;
  readonly transport_fee: Mmk | null;
  readonly starts_at: Date;
  readonly ends_at: Date;
  readonly block_starts_at: Date;
  readonly block_ends_at: Date;
  readonly status: number;
  readonly updated_at: Date;
  readonly items: readonly ChangeItem[];
}

@Injectable()
export class BookingChangesRepository {
  /** The booking with its items, without a lock; null when there is none. */
  async load(db: Tx, id: string): Promise<ChangeBooking | null> {
    const row = await db.bookings.findUnique({
      where: { id },
      include: { booking_items: { orderBy: { sort_order: 'asc' } } },
    });
    if (row === null) return null;
    return {
      id: row.id,
      branch_id: row.branch_id,
      booked_employee_id: row.booked_employee_id,
      location_type: row.location_type,
      home_address: row.home_address,
      home_address_note: row.home_address_note,
      transport_fee: row.transport_fee_amount === null ? null : (row.transport_fee_amount as Mmk),
      starts_at: row.starts_at,
      ends_at: row.ends_at,
      block_starts_at: row.block_starts_at,
      block_ends_at: row.block_ends_at,
      status: row.status,
      updated_at: row.updated_at,
      items: row.booking_items.map((item) => ({
        id: item.id,
        sort_order: item.sort_order,
        service_id: item.service_id,
        service_variant_id: item.service_variant_id,
        unit_price: item.unit_price_amount as Mmk,
        duration_minutes: item.duration_minutes,
        buffer_minutes: item.buffer_minutes,
      })),
    };
  }
}
