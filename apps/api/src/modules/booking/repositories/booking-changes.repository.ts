import { Injectable } from '@nestjs/common';
import { type Mmk, BookingStatus } from '@point/shared';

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
  readonly channel: number;
  readonly updated_at: Date;
  readonly items: readonly ChangeItem[];
}

/** What the confirm writes: the new booking row and its items in the final order (`id` of an added row is minted by the caller). */
export interface RescheduleWrite {
  readonly id: string;
  readonly employee_id: string;
  readonly location_type: number;
  readonly home_address: string | null;
  readonly home_address_note: string | null;
  readonly transport_fee: Mmk | null;
  readonly starts_at: Date;
  readonly ends_at: Date;
  readonly block_starts_at: Date;
  readonly block_ends_at: Date;
  readonly business_date: string;
  readonly items: readonly {
    readonly id: string;
    readonly existing: boolean;
    readonly sort_order: number;
    readonly service_id: string;
    readonly service_variant_id: string | null;
    readonly unit_price: Mmk;
    readonly duration_minutes: number;
    readonly buffer_minutes: number;
  }[];
  readonly removed_item_ids: readonly string[];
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
      channel: row.channel,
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

  /**
   * The confirm's writes (design D7 step 6 – 7): `sort_order + 1000` on every row first, so the unique index
   * `(booking_id, sort_order)` is never met while rows are renumbered; then the kept and changed rows in place, the
   * added rows inserted, the removed rows deleted (owner A2), and the booking row. The caller holds the row lock.
   */
  async applyReschedule(tx: Tx, write: RescheduleWrite, at: Date): Promise<void> {
    await tx.booking_items.updateMany({
      where: { booking_id: write.id },
      data: { sort_order: { increment: 1000 } },
    });
    for (const item of write.items) {
      const data = {
        sort_order: item.sort_order,
        service_id: item.service_id,
        service_variant_id: item.service_variant_id,
        unit_price_amount: item.unit_price,
        duration_minutes: item.duration_minutes,
        buffer_minutes: item.buffer_minutes,
        updated_at: at,
      };
      if (item.existing) {
        await tx.booking_items.update({ where: { id: item.id }, data });
      } else {
        await tx.booking_items.create({ data: { ...data, id: item.id, booking_id: write.id } });
      }
    }
    if (write.removed_item_ids.length > 0) {
      // hard-delete: D-DAT-05 — owner A2: a removed item of a BOOKED booking; the audit row keeps its before-image
      await tx.booking_items.deleteMany({
        where: { booking_id: write.id, id: { in: [...write.removed_item_ids] } },
      });
    }
    await tx.bookings.update({
      where: { id: write.id },
      data: {
        booked_employee_id: write.employee_id,
        location_type: write.location_type,
        home_address: write.home_address,
        home_address_note: write.home_address_note,
        transport_fee_amount: write.transport_fee,
        starts_at: write.starts_at,
        ends_at: write.ends_at,
        block_starts_at: write.block_starts_at,
        block_ends_at: write.block_ends_at,
        business_date: new Date(`${write.business_date}T00:00:00Z`),
        updated_at: at,
      },
    });
  }

  /** The cancel's write (design D8): the caller holds the row lock and has checked the booking is BOOKED. */
  async markCancelled(
    tx: Tx,
    id: string,
    fields: {
      readonly reason_id: string;
      readonly note: string | null;
      readonly actor: number;
      readonly user_id: string | null;
    },
    at: Date,
  ): Promise<void> {
    await tx.bookings.update({
      where: { id },
      data: {
        status: BookingStatus.CANCELLED,
        cancelled_at: at,
        cancel_reason_id: fields.reason_id,
        cancel_note: fields.note,
        cancelled_by_actor: fields.actor,
        cancelled_by_user_id: fields.user_id,
        updated_at: at,
      },
    });
  }
}
