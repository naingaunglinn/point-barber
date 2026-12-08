import type { PriceKey } from '../price-quote/resolve-price.js';
import type { CatalogueBooking } from './catalogue-bookings.port.js';

// "The price went up" (add-booking-config-warnings design D4 · proposal readings 1 – 2 · owner BW4 ★ · D-SVC-04):
// a booking is listed when the price that applies on its `business_date` — resolved for its location, the item's
// variant and the booked employee (P2-RULE-03) — is higher after the write than before it. A price that was not
// set before, or is not set after, is not a rise: "went up" needs two prices. No amount changes either way (the
// booking keeps its snapshot) and none is sent. Pure: the caller builds the two lookups from the grid rows read
// before the plan is applied and after.

/** The price in whole MMK that applies for the key, or null when the service is not sold for it. */
export type PriceLookup = (key: PriceKey) => bigint | null;

/** The bookings holding an item of `serviceId` whose price this write raised, each once, in the input order. */
export function raisedBookings(
  bookings: readonly CatalogueBooking[],
  serviceId: string,
  before: PriceLookup,
  after: PriceLookup,
): CatalogueBooking[] {
  return bookings.filter((booking) =>
    booking.items.some((item) => {
      if (item.service_id !== serviceId) return false;
      const key: PriceKey = {
        date: booking.business_date,
        location: booking.location_type,
        employeeId: booking.employee_id,
        variantId: item.service_variant_id,
      };
      const was = before(key);
      const now = after(key);
      return was !== null && now !== null && now > was;
    }),
  );
}
