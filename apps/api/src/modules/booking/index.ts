// Public surface of the `booking` module (CG-ARCH-01 · ADR-001 rule 1).
export { BookingModule } from './booking.module.js';
export { type BookedInRange, type BookedRange, BookingReads } from './reads/booking-reads.js';
export { BookingsCustomersReport } from './reports/bookings-customers.report.js';
export {
  type VisitCustomerCounts,
  type VisitCustomersPort,
  VisitCustomersRegistry,
} from './reports/visit-customers-port.js';
export { BookingItems } from './bookings/booking-items.js';
export { type CancelReasonRef, CancelReasons } from './cancel-reasons/cancel-reasons.js';
export {
  type ActivityEntry,
  CUSTOMER_CREATE,
  CUSTOMER_REACTIVATE,
  CUSTOMER_RESTORE,
  type CustomerActivity,
  type CustomerRef,
  type CustomerTotals,
  Customers,
  type MatchResult,
} from './customers/customers.js';
export type { RecentVisit } from './customers/preferred-barber.js';
