import { z } from 'zod';

import {
  BookingCancelActor,
  BookingChannel,
  BookingStatus,
  CustomerStatus,
  LocationType,
} from '../constants/status.js';
import { customerNameSchema, customerPhoneSchema } from './customers.js';
import { warningSchema } from './sales.js';
import {
  codeOf,
  employeeRefSchema,
  repeated,
  userRefSchema,
  wireAmount,
  wireDate,
  wireDateTime,
} from './wire.js';

// add-staff-booking — P3.BKG.03 – 06 (API Part 3 v1.4 §4 · §11 · OpenAPI Part 3 `BookingCreate`, `Booking`,
// `BookingItem`, `BookingCancelInfo`, `BookingCreated` · API-ERR-03 · design D4). Request objects are plain
// z.object: an unknown member — a `phone` on a details edit (P3.BKG.06) — is stripped (CG-API-03). A failed
// bound is the Zod issue name (`too_small` / `too_big` / `invalid_type` / `invalid_format`).

/** DB Part 3 v3 `bookings`; OpenAPI `BookingCreate` · owner SB3 (addresses ≤ 1,000 after trimming). */
export const BookingLimits = {
  /** 32 random bytes as base64url without padding (ADR-004). */
  MANAGE_TOKEN_LENGTH: 43,
  ADDRESS_MAX: 1_000,
  /** `booking_items.buffer_minutes` (DB Part 3 · D-SVC-07). */
  BUFFER_MAX: 120,
} as const;

/** The client-made manage token: 43 characters of `A-Z a-z 0-9 _ -` (API-IDEM-03 · D-BKG-11). */
export const manageTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/**
 * The home address or its note: at most 1,000 characters after trimming. No `min`: a blank address on a HOME
 * booking is the domain's 422 `home_address_required` (design D4 step 3), never a 400.
 */
const addressTextSchema = z.string().trim().max(BookingLimits.ADDRESS_MAX);

/** `ItemRef` — one requested item; `service_variant_id` is needed for an OPTIONS service (`variant_required`). */
export const bookingItemRefSchema = z.object({
  service_id: z.uuid(),
  service_variant_id: z.uuid().nullable().optional(),
});

/**
 * P3.BKG.04 body — OpenAPI `BookingCreate`. At least one item and no maximum for staff (owner #8). A BRANCH
 * booking that carries an address member (not null) is one issue on that member (`home_address` first); a HOME
 * booking without a usable address is checked by the domain, which answers 422.
 */
export const bookingCreateSchema = z
  .object({
    manage_token: manageTokenSchema,
    branch_id: z.uuid(),
    location_type: codeOf(LocationType),
    home_address: addressTextSchema.nullable().optional(),
    home_address_note: addressTextSchema.nullable().optional(),
    booked_employee_id: z.uuid(),
    starts_at: wireDateTime,
    items: z.array(bookingItemRefSchema).min(1),
    phone: customerPhoneSchema,
    customer_name: customerNameSchema,
    expected_total_amount: wireAmount.nullable().optional(),
  })
  .superRefine((body, ctx) => {
    if (body.location_type !== LocationType.BRANCH) return;
    for (const member of ['home_address', 'home_address_note'] as const) {
      const value = body[member];
      if (value !== undefined && value !== null) {
        ctx.addIssue({ code: 'custom', input: value, path: [member] });
        return;
      }
    }
  });

/**
 * P3.BKG.06 body — only the name for this booking and the home address text change (owner #10); every member
 * but `expected_updated_at` (with its offset and milliseconds, API-IDEM-04) is optional. A `phone` is ignored.
 */
export const bookingDetailsUpdateSchema = z.object({
  customer_name: customerNameSchema.optional(),
  home_address: addressTextSchema.nullable().optional(),
  home_address_note: addressTextSchema.nullable().optional(),
  expected_updated_at: wireDateTime,
});

/**
 * P3.BKG.03 query: business dates `from` / `to` (the service gives each its default) and `status` repeated
 * (`status=1&status=2`). No default here: without `status` the service lists BOOKED, STARTED and today's
 * CANCELLED bookings (design D8).
 */
export const myBookingsQuerySchema = z.object({
  from: wireDate.optional(),
  to: wireDate.optional(),
  // Digits only: `?status=` or a blank is a 400, never status 0 (CANCELLED).
  status: repeated(
    z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(BookingStatus)),
  ).optional(),
});

export type BookingItemRef = z.infer<typeof bookingItemRefSchema>;
export type BookingCreate = z.infer<typeof bookingCreateSchema>;
export type BookingDetailsUpdate = z.infer<typeof bookingDetailsUpdateSchema>;
export type MyBookingsQuery = z.infer<typeof myBookingsQuerySchema>;

/** OpenAPI `BookingItem` — the quote of the booking date, snapshotted (D-SVC-04 · D-SVC-05 · D-SVC-07). */
export const bookingItemSchema = z.strictObject({
  id: z.uuid(),
  sort_order: z.int().min(1),
  service: z.strictObject({
    id: z.uuid(),
    name_mm: z.string(),
    name_en: z.string().nullable(),
  }),
  service_variant_id: z.uuid().nullable(),
  variant_label_mm: z.string().nullable(),
  variant_label_en: z.string().nullable(),
  unit_price_amount: wireAmount,
  duration_minutes: z.int().min(1),
  buffer_minutes: z.int().min(0).max(BookingLimits.BUFFER_MAX),
});

/** OpenAPI `BookingCancelInfo` — the cancel block of a CANCELLED booking (P3-RULE-07). */
export const bookingCancelInfoSchema = z.strictObject({
  cancelled_at: wireDateTime,
  reason: z.strictObject({
    id: z.uuid(),
    name_mm: z.string(),
    name_en: z.string().nullable(),
    system_code: z.int().nullable(),
  }),
  note: z.string().nullable(),
  actor: codeOf(BookingCancelActor),
  by_user: employeeRefSchema.nullable(),
});

/** OpenAPI `NoshowState` — the no-show timer of a BOOKED booking; `null` until add-booking-noshow (design D8). */
export const bookingNoshowSchema = z.strictObject({
  alarm_at: wireDateTime,
  auto_cancel_at: wireDateTime,
  snoozes_left: z.int().min(0).max(4),
  next_alarm_at: wireDateTime.nullable(),
});

/**
 * OpenAPI `Booking` — the totals are computed, never stored (P3-RULE-05): `subtotal_amount` = Σ item prices,
 * `total_amount` = subtotal + the transport fee. `visit_id` and `noshow` are `null` until the changes that
 * fill them (proposal readings 5 and 6).
 */
export const bookingSchema = z.strictObject({
  id: z.uuid(),
  branch_id: z.uuid(),
  business_date: wireDate,
  status: codeOf(BookingStatus),
  channel: codeOf(BookingChannel),
  created_by: userRefSchema.nullable(),
  customer: z.strictObject({
    id: z.uuid(),
    name: z.string(),
    phone: z.string(),
    status: codeOf(CustomerStatus),
  }),
  customer_name: z.string(),
  booked_employee: employeeRefSchema,
  location_type: codeOf(LocationType),
  home_address: z.string().nullable(),
  home_address_note: z.string().nullable(),
  transport_fee_amount: wireAmount.nullable(),
  starts_at: wireDateTime,
  ends_at: wireDateTime,
  block_starts_at: wireDateTime,
  block_ends_at: wireDateTime,
  items: z.array(bookingItemSchema),
  subtotal_amount: wireAmount,
  total_amount: wireAmount,
  duration_minutes: z.int().min(0),
  cancel: bookingCancelInfoSchema.nullable(),
  visit_id: z.uuid().nullable(),
  noshow: bookingNoshowSchema.nullable(),
  created_at: wireDateTime,
  updated_at: wireDateTime,
});

/** OpenAPI `BookingCreated` — the 201 / 200 answer of P3.BKG.04: the booking, its link once, the warnings. */
export const bookingCreatedSchema = bookingSchema.extend({
  manage_url: z.url(),
  warnings: z.array(warningSchema),
});

export type BookingItemDto = z.infer<typeof bookingItemSchema>;
export type BookingCancelInfoDto = z.infer<typeof bookingCancelInfoSchema>;
export type BookingDto = z.infer<typeof bookingSchema>;
export type BookingCreatedDto = z.infer<typeof bookingCreatedSchema>;
