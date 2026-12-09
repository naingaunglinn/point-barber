// Public surface of the `catalog` module (CG-ARCH-01 · ADR-001 rule 1).
export { CatalogModule } from './catalog.module.js';
export { Eligibility, type EligibilityPair } from './eligibility/eligibility.js';
export type { DayEligibility } from './eligibility/eligible-by-date.js';
export {
  type ItemRefusal,
  PriceQuote,
  type Quote,
  type QuoteEachInput,
  type QuotePair,
  type QuoteInput,
  type QuoteRefusal,
  type QuoteSettings,
  type QuoteSheet,
  type QuotedItem,
  toQuoteDto,
} from './price-quote/price-quote.js';
export { type PilotCatalogueKeys, PilotCatalogue } from './pilot/pilot-catalogue.js';
export {
  type BookableService,
  HomeService,
  PublicCatalog,
} from './public-catalog/public-catalog.js';
export { ServiceCatalog } from './service-list/service-catalog.js';
export { ServiceDetail, type ServiceViewer } from './service-detail/service-detail.js';
export { ServiceOptions, type OptionsSetResult } from './options/service-options.js';
// add-staff-booking (design D8): the names of a variant's option values, for the booking item's label.
export { VariantLabels, type VariantValueNames } from './options/variant-labels.js';
// add-booking-config-warnings (design D1): the port `catalog` declares and `booking` implements.
export {
  type CatalogueBooking,
  CatalogueBookings,
  type CatalogueBookingsPort,
} from './bookings/catalogue-bookings.port.js';
