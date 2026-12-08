import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { CatalogueBooking, CatalogueBookingsPort } from '../../catalog/index.js';
import { CatalogueBookingsRepository } from '../repositories/catalogue-bookings.repository.js';

// The booking side of the port `catalog` declares (add-booking-config-warnings design D1 · ADR-001 rule 1):
// the BOOKED bookings that hold a service or a variant, from a business date on. `BookingModule` registers it
// at start-up through `CatalogueBookings.use`; `catalog` never imports `booking`.
@Injectable()
export class BookingsForCatalogue implements CatalogueBookingsPort {
  constructor(private readonly repository: CatalogueBookingsRepository) {}

  holdingService(
    db: Tx,
    query: Parameters<CatalogueBookingsPort['holdingService']>[1],
  ): Promise<CatalogueBooking[]> {
    return this.repository.holdingService(db, query);
  }

  holdingVariants(
    db: Tx,
    query: Parameters<CatalogueBookingsPort['holdingVariants']>[1],
  ): Promise<CatalogueBooking[]> {
    return this.repository.holdingVariants(db, query);
  }
}
