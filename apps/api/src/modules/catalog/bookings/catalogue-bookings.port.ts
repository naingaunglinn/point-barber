import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The port from `catalog` to the bookings (add-booking-config-warnings design D1 · ADR-001 rule 1 · D-BKG-19):
// `booking` imports `catalog` (the quote, the services), so `catalog` declares what it needs and `booking`
// implements it and registers itself at start-up — the pattern of `BookedBlocksPort` and `StatusWarnings`. The
// port only reads: a catalogue, price or eligibility write never changes a booking (D-SVC-04 · D-BKG-19).

/** One BOOKED booking as the warnings of the catalogue writes read it. */
export interface CatalogueBooking {
  readonly booking_id: string;
  /** `bookings.booked_employee_id` */
  readonly employee_id: string;
  readonly branch_id: string;
  /** `bookings.location_type` — 1 BRANCH · 2 HOME. */
  readonly location_type: number;
  /** The Myanmar calendar date, `YYYY-MM-DD`. */
  readonly business_date: string;
  readonly starts_at: Date;
  readonly ends_at: Date;
  readonly items: readonly {
    readonly service_id: string;
    readonly service_variant_id: string | null;
  }[];
}

export interface CatalogueBookingsPort {
  /**
   * The BOOKED (status 1) bookings with `business_date` on or after `from` that hold an item of the service,
   * optionally only at some branches or with some employees, by `starts_at` then id, at most `take`.
   */
  holdingService(
    db: Tx,
    query: {
      readonly service_id: string;
      readonly from: string;
      readonly branch_ids?: readonly string[];
      readonly employee_ids?: readonly string[];
      readonly take: number;
    },
  ): Promise<CatalogueBooking[]>;
  /** The same, holding an item of one of the variants. */
  holdingVariants(
    db: Tx,
    query: {
      readonly variant_ids: readonly string[];
      readonly from: string;
      readonly take: number;
    },
  ): Promise<CatalogueBooking[]>;
}

/**
 * The holder `catalog` calls; `booking` registers its implementation in `onModuleInit`. With nothing registered
 * (a test of `catalog` alone) every read answers no booking.
 */
@Injectable()
export class CatalogueBookings implements CatalogueBookingsPort {
  private port: CatalogueBookingsPort | undefined;

  use(port: CatalogueBookingsPort): void {
    this.port = port;
  }

  async holdingService(
    db: Tx,
    query: Parameters<CatalogueBookingsPort['holdingService']>[1],
  ): Promise<CatalogueBooking[]> {
    return this.port === undefined ? [] : this.port.holdingService(db, query);
  }

  async holdingVariants(
    db: Tx,
    query: Parameters<CatalogueBookingsPort['holdingVariants']>[1],
  ): Promise<CatalogueBooking[]> {
    return this.port === undefined ? [] : this.port.holdingVariants(db, query);
  }
}
