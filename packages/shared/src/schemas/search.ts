import { z } from 'zod';

import { BookingStatus, CustomerStatus } from '../constants/status.js';
import { codeOf, wireAmount, wireDateTime } from './wire.js';

// Global search (P1.SYS.04 · API Part 1 v1.12 `globalSearch` · API Part 3 §6 · API Part 4 P4-RULE-18 ·
// add-global-search design D2 · owner GS-A … GS-D). `GET /v1/search?q=&limit=` answers four groups; the
// customers and bookings items are the objects of Part 3 §6 (GS-C), the sales item is `SaleSearchHit`, the
// employees item the OpenAPI `SearchHit` (part A2).

export const SearchLimits = {
  Q_MIN: 2,
  Q_MAX: 100,
  LIMIT_MIN: 1,
  LIMIT_MAX: 10,
  LIMIT_DEFAULT: 5,
} as const;

/** The query of P1.SYS.04: `q` trimmed, 2 – 100 characters; `limit` 1 – 10 per group, default 5. */
export const globalSearchQuerySchema = z.object({
  q: z.string().trim().min(SearchLimits.Q_MIN).max(SearchLimits.Q_MAX),
  limit: z.coerce
    .number()
    .int()
    .min(SearchLimits.LIMIT_MIN)
    .max(SearchLimits.LIMIT_MAX)
    .default(SearchLimits.LIMIT_DEFAULT),
});
export type GlobalSearchQuery = z.infer<typeof globalSearchQuerySchema>;

/** `CustomerSearchHit` — Part 3 §6 (owner GS-C = A). */
export const customerSearchHitSchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  phone: z.string(),
  status: codeOf(CustomerStatus),
});

/** `BookingSearchHit` — Part 3 §6 (owner GS-C = A); no phone (owner GS3). */
export const bookingSearchHitSchema = z.strictObject({
  id: z.uuid(),
  starts_at: wireDateTime,
  branch_id: z.uuid(),
  customer_name: z.string(),
  booked_employee_id: z.uuid(),
  status: codeOf(BookingStatus),
});

/** `SaleSearchHit` — Part 4 P4-RULE-18; `total_amount` whole MMK as a JSON integer (D-PLT-04). */
export const saleSearchHitSchema = z.strictObject({
  id: z.uuid(),
  receipt_number: z.string(),
  finished_at: wireDateTime,
  branch_id: z.uuid(),
  total_amount: wireAmount,
});

/** `SearchHit` — the employees group (owner GS-A = A): `type` `employee`, `link_path` `/employees/<id>`. */
export const searchHitSchema = z.strictObject({
  id: z.uuid(),
  type: z.enum(['customer', 'booking', 'sale', 'employee']),
  title: z.string(),
  subtitle: z.string().nullable().optional(),
  branch_id: z.uuid().nullable().optional(),
  link_path: z.string().optional(),
});

/** `GlobalSearchResult` — always the four members; a group the caller may not see is `[]`. */
export const globalSearchResultSchema = z.strictObject({
  customers: z.array(customerSearchHitSchema),
  bookings: z.array(bookingSearchHitSchema),
  sales: z.array(saleSearchHitSchema),
  employees: z.array(searchHitSchema),
});

export type CustomerSearchHit = z.infer<typeof customerSearchHitSchema>;
export type BookingSearchHit = z.infer<typeof bookingSearchHitSchema>;
export type SaleSearchHit = z.infer<typeof saleSearchHitSchema>;
export type SearchHit = z.infer<typeof searchHitSchema>;
export type GlobalSearchResult = z.infer<typeof globalSearchResultSchema>;
