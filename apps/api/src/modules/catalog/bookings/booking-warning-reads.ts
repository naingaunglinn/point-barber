import { Inject, Injectable } from '@nestjs/common';
import type { WarningDto } from '@point/shared';
import type { Logger } from 'pino';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { WARNING_ITEMS_MAX } from '../../../common/limits.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { bookingItem, cut, serviceInactiveWarning } from './booking-warnings.js';
import { type CatalogueBooking, CatalogueBookings } from './catalogue-bookings.port.js';

// What the catalogue, price and eligibility writes read to warn (add-booking-config-warnings design D1 · D2 · D6 ·
// CG-ARCH-09): the BOOKED bookings that hold a service, read in the write's own transaction, never more than
// `WARNING_ITEMS_MAX` of them — a longer list is cut and one `warn` line says so (the pattern of
// `FutureBookingWarnings`). Nothing here writes a booking (D-BKG-19).
@Injectable()
export class BookingWarningReads {
  constructor(
    private readonly bookings: CatalogueBookings,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  /** The bookings holding the service from a date on, at most `WARNING_ITEMS_MAX`. */
  async holdingService(
    db: Tx,
    query: {
      readonly service_id: string;
      readonly from: string;
      readonly branch_ids?: readonly string[];
      readonly employee_ids?: readonly string[];
    },
  ): Promise<CatalogueBooking[]> {
    const rows = await this.bookings.holdingService(db, { ...query, take: WARNING_ITEMS_MAX + 1 });
    const { kept, cut: capped } = cut(rows);
    if (capped)
      this.log.warn(
        { code: 'booking_warning_cut', service_id: query.service_id },
        'warning list cut',
      );
    return [...kept];
  }

  /** The bookings holding one of the variants from a date on, at most `WARNING_ITEMS_MAX`. */
  async holdingVariants(
    db: Tx,
    query: { readonly variant_ids: readonly string[]; readonly from: string },
  ): Promise<CatalogueBooking[]> {
    const rows = await this.bookings.holdingVariants(db, { ...query, take: WARNING_ITEMS_MAX + 1 });
    const { kept, cut: capped } = cut(rows);
    if (capped) this.log.warn({ code: 'booking_warning_cut' }, 'warning list cut');
    return [...kept];
  }

  /** P2.SVC.04 / 05 / 06 — `service_inactive_with_bookings`, or no warning. */
  async serviceInactive(
    db: Tx,
    query: {
      readonly service_id: string;
      readonly from: string;
      readonly branch_ids?: readonly string[];
    },
  ): Promise<WarningDto[]> {
    const warning = serviceInactiveWarning(
      (await this.holdingService(db, query)).map((row) => bookingItem(row)),
    );
    return warning === null ? [] : [warning];
  }
}
