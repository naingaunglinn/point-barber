import { z } from 'zod';

import { PUBLIC_ARRAY_MAX } from '../constants/limits.js';
import { BookingCancelActor, BookingStatus, LocationType } from '../constants/status.js';
import { maskPhone } from '../phone/phone.js';
import type { E164 } from '../phone/phone.js';
import { AVAILABILITY_ITEM_PATTERN } from './availability.js';
import { BookingLimits, bookingItemRefSchema, manageTokenSchema } from './booking.js';
import { customerNameSchema, customerPhoneSchema } from './customers.js';
import { codeOf, wireAmount, wireDate, wireDateTime } from './wire.js';

// The website booking — P3.PUB.01 – 07 (API Part 3 v1.8 §4b · OpenAPI Part 3 `PublicBookingOptions`,
// `PublicAvailabilityDates`, `PublicAvailabilitySlots`, `PublicQuoteRequest`, `PublicQuote`,
// `PublicBookingCreate`, `PublicBooking`, `PublicBookingCreated` · add-public-booking-modal design D2 · D5 ·
// owner PB1 ★ · PB7 ★ · PB-A (c)). Requests are plain z.object (an unknown member is stripped — CG-API-03); every
// answer is strict. A failed bound is the Zod issue name (`too_small` / `too_big` / `invalid_format`).
// The business cap `booking.public_max_services` is checked at runtime, not here (design D3): a schema answer
// would come before the counters, against Part 3's order.

/** Request bounds of OpenAPI `PublicBookingCreate` · owner PB-A (c) = A (17/Nov/2026). */
export const PublicBookingLimits = {
  /** `captcha_token`: 1 – 2,048 characters (Cloudflare's own bound). */
  CAPTCHA_TOKEN_MAX: 2_048,
  /** The honeypot `website`: at most 1,000 characters; a filled one is the bot check's `captcha_failed`. */
  HONEYPOT_MAX: 1_000,
} as const;

/** The branch code of a public address: 1 – 10 letters and digits (OpenAPI `branch`). */
export const publicBranchCodeSchema = z.string().regex(/^[A-Za-z0-9]{1,10}$/);

/** A query `location_type` — digits as a string; absent = 1 BRANCH (OpenAPI `location_type` default). */
const queryLocation = z.coerce
  .number()
  .pipe(z.literal([LocationType.BRANCH, LocationType.HOME]))
  .default(LocationType.BRANCH);

/** A repeatable query member: none → an empty list, one value → a list of one. */
const listOf = (value: unknown): unknown[] => {
  if (value === undefined) return [];
  const list: unknown[] = Array.isArray(value) ? value : [value];
  return list;
};

/** `item`, repeatable, at least one, at most `PUBLIC_ARRAY_MAX` (owner PB7 ★): else 400 `validation`. */
const queryItems = z.preprocess(
  listOf,
  z.array(z.string().regex(AVAILABILITY_ITEM_PATTERN)).min(1).max(PUBLIC_ARRAY_MAX),
);

/** P3.PUB.01 query — the branch by its code and the location (default BRANCH). */
export const publicOptionsQuerySchema = z.object({
  branch: publicBranchCodeSchema,
  location_type: queryLocation,
});

/** P3.PUB.02 query: `from … to` default to the whole advance window (the function applies the defaults). */
export const publicAvailabilityDatesQuerySchema = z.object({
  branch: publicBranchCodeSchema,
  location_type: queryLocation,
  item: queryItems,
  employee_id: z.uuid().optional(),
  from: wireDate.optional(),
  to: wireDate.optional(),
});

/** P3.PUB.03 query: the slots of one date. */
export const publicAvailabilitySlotsQuerySchema = z.object({
  branch: publicBranchCodeSchema,
  location_type: queryLocation,
  item: queryItems,
  employee_id: z.uuid().optional(),
  date: wireDate,
});

/** P3.PUB.04 query: `employee_id` repeats (the barbers the visitor may be offered). */
export const publicAvailabilityNextQuerySchema = z.object({
  branch: publicBranchCodeSchema,
  location_type: queryLocation,
  item: queryItems,
  employee_id: z.preprocess(listOf, z.array(z.uuid()).max(PUBLIC_ARRAY_MAX)),
});

/** One requested item of the quote or the create (OpenAPI `ItemRef`). */
const itemsSchema = z.array(bookingItemRefSchema).min(1).max(PUBLIC_ARRAY_MAX);

/** P3.PUB.05 body — OpenAPI `PublicQuoteRequest`. */
export const publicQuoteRequestSchema = z.object({
  branch: publicBranchCodeSchema,
  location_type: z.literal([LocationType.BRANCH, LocationType.HOME]),
  date: wireDate,
  employee_id: z.uuid().nullable().optional(),
  items: itemsSchema,
});

const addressTextSchema = z.string().trim().max(BookingLimits.ADDRESS_MAX);

/**
 * P3.PUB.06 body — OpenAPI `PublicBookingCreate`. `expected_total_amount` is required (whole MMK, ≥ 0 — the
 * visitor states the total he saw, P3-RULE-04 · owner PB1 ★). A BRANCH booking that carries an address member
 * (not null) is one issue on that member (`home_address` first), as the staff create.
 */
export const publicBookingCreateSchema = z
  .object({
    captcha_token: z.string().min(1).max(PublicBookingLimits.CAPTCHA_TOKEN_MAX),
    website: z.string().max(PublicBookingLimits.HONEYPOT_MAX).optional(),
    manage_token: manageTokenSchema,
    branch: publicBranchCodeSchema,
    location_type: z.literal([LocationType.BRANCH, LocationType.HOME]),
    home_address: addressTextSchema.nullable().optional(),
    home_address_note: addressTextSchema.nullable().optional(),
    employee_id: z.uuid(),
    starts_at: wireDateTime,
    items: itemsSchema,
    name: customerNameSchema,
    phone: customerPhoneSchema,
    expected_total_amount: wireAmount,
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

export type PublicOptionsQuery = z.infer<typeof publicOptionsQuerySchema>;
export type PublicAvailabilityDatesQuery = z.infer<typeof publicAvailabilityDatesQuerySchema>;
export type PublicAvailabilitySlotsQuery = z.infer<typeof publicAvailabilitySlotsQuerySchema>;
export type PublicAvailabilityNextQuery = z.infer<typeof publicAvailabilityNextQuerySchema>;
export type PublicQuoteRequest = z.infer<typeof publicQuoteRequestSchema>;
export type PublicBookingCreate = z.infer<typeof publicBookingCreateSchema>;

// ── Answers (API-PUB-02: no customer, phone, user, staff contact or block member anywhere) ───────────────────────

const text = z.string();
const maybeText = z.string().nullable();

/** OpenAPI `PublicBranch` — what the website shows of a branch (the same members as the info pages). */
export const publicBookingBranchSchema = z.strictObject({
  code: text,
  name_mm: text,
  name_en: maybeText,
  address_mm: maybeText,
  address_en: maybeText,
  phone: maybeText,
  map_url: maybeText,
});

/** OpenAPI `PublicVariantCell` — a cell sold at this branch and location (FE-BK-06). */
export const publicVariantCellSchema = z.strictObject({
  id: z.uuid(),
  value_ids: z.array(z.uuid()),
  label_mm: text,
  label_en: maybeText,
  price_amount: wireAmount,
  duration_minutes: z.int(),
});

/** OpenAPI `PublicService` — `price_amount` is the branch-level price of a SIMPLE service (OPEN-35). */
export const publicBookingServiceSchema = z.strictObject({
  id: z.uuid(),
  category_id: z.uuid(),
  name_mm: text,
  name_en: maybeText,
  public_description_mm: maybeText,
  public_description_en: maybeText,
  image_url: maybeText,
  pricing_mode: z.literal([1, 2]),
  price_amount: wireAmount.nullable(),
  duration_minutes: z.int().nullable(),
  price_varies_by_barber: z.boolean(),
  option_groups: z.array(
    z.strictObject({
      id: z.uuid(),
      name_mm: text,
      name_en: maybeText,
      values: z.array(z.strictObject({ id: z.uuid(), name_mm: text, name_en: maybeText })),
    }),
  ),
  variants: z.array(publicVariantCellSchema),
});

/** OpenAPI `PublicBarber` — photo and specialty only when `public_profile` is on (FE-BK-07). */
export const publicBookingBarberSchema = z.strictObject({
  id: z.uuid(),
  name_mm: text,
  name_en: maybeText,
  photo_url: maybeText,
  public_specialty_mm: maybeText,
  public_specialty_en: maybeText,
  service_ids: z.array(z.uuid()),
  home_service_ids: z.array(z.uuid()),
});

/** OpenAPI `PublicBookingOptions` (P3.PUB.01). */
export const publicBookingOptionsSchema = z.strictObject({
  branch: publicBookingBranchSchema,
  location_type: z.literal([LocationType.BRANCH, LocationType.HOME]),
  home_available: z.boolean(),
  categories: z.array(
    z.strictObject({
      id: z.uuid(),
      name_mm: text,
      name_en: maybeText,
      sort_order: z.int(),
    }),
  ),
  services: z.array(publicBookingServiceSchema),
  barbers: z.array(publicBookingBarberSchema),
  transport_fee_amount: wireAmount.nullable(),
  rules: z.strictObject({
    slot_interval_minutes: z.int(),
    advance_window_days: z.int(),
    customer_change_cutoff_minutes: z.int(),
    max_services: z.int(),
  }),
});

/** OpenAPI `PublicAvailabilityDates` (P3.PUB.02) — derived from #33's `AvailabilityDates` without block members. */
export const publicAvailabilityDatesSchema = z.strictObject({
  window: z.strictObject({ from: wireDate, to: wireDate }),
  no_eligible_employee: z.boolean(),
  dates: z.array(
    z.strictObject({
      date: wireDate,
      state: z.enum(['available', 'full', 'closed']),
      first_slot_at: wireDateTime.nullable(),
      closure_notice_mm: maybeText,
      closure_notice_en: maybeText,
    }),
  ),
  next_available_at: wireDateTime.nullable(),
});

/** OpenAPI `PublicAvailabilitySlots` (P3.PUB.03) — no block or buffer member (API-PUB-02). */
export const publicAvailabilitySlotsSchema = z.strictObject({
  date: wireDate,
  slot_interval_minutes: z.int(),
  duration_minutes: z.int(),
  no_eligible_employee: z.boolean(),
  slots: z.array(
    z.strictObject({
      starts_at: wireDateTime,
      ends_at: wireDateTime,
      employee_ids: z.array(z.uuid()),
    }),
  ),
  next_available_at: wireDateTime.nullable(),
});

/** P3.PUB.04's answer: `{ items: [{ employee_id, next_available_at }] }`. */
export const publicAvailabilityNextSchema = z.strictObject({
  items: z.array(
    z.strictObject({ employee_id: z.uuid(), next_available_at: wireDateTime.nullable() }),
  ),
});

/** OpenAPI `PublicQuoteItem`. */
export const publicQuoteItemSchema = z.strictObject({
  service_id: z.uuid(),
  service_variant_id: z.uuid().nullable(),
  service_name_mm: text,
  service_name_en: maybeText,
  variant_label_mm: maybeText,
  variant_label_en: maybeText,
  sold: z.boolean(),
  reason: z
    .enum(['not_sold_here', 'variant_required', 'service_inactive', 'category_inactive'])
    .nullable(),
  unit_price_amount: wireAmount.nullable(),
  duration_minutes: z.int().nullable(),
});

/** OpenAPI `PublicQuote` (P3.PUB.05) — whole MMK (D-PLT-04). */
export const publicQuoteSchema = z.strictObject({
  complete: z.boolean(),
  items: z.array(publicQuoteItemSchema),
  transport_fee_amount: wireAmount.nullable(),
  total_amount: wireAmount,
  duration_minutes: z.int(),
});

/** OpenAPI `PublicBookingItem`. */
export const publicBookingItemSchema = z.strictObject({
  booking_item_id: z.uuid(),
  service_id: z.uuid(),
  service_name_mm: text,
  service_name_en: maybeText,
  service_variant_id: z.uuid().nullable(),
  variant_label_mm: maybeText,
  variant_label_en: maybeText,
  unit_price_amount: wireAmount,
  duration_minutes: z.int(),
});

/**
 * OpenAPI `PublicBooking` (P3.PUB.06 – 07). No customer, `customer_name`, phone, `phone_normalized`, user id,
 * `created_by`, staff contact, `block_starts_at`, `block_ends_at` or `buffer_minutes`: the only phone member is
 * `phone_masked` and the barber is `employee` (spec "Public booking answers never carry …" · API-PUB-02).
 */
export const publicBookingSchema = z.strictObject({
  status: codeOf(BookingStatus),
  branch: publicBookingBranchSchema,
  location_type: z.literal([LocationType.BRANCH, LocationType.HOME]),
  home_address: maybeText,
  home_address_note: maybeText,
  employee: z.strictObject({
    id: z.uuid(),
    name_mm: text,
    name_en: maybeText,
    photo_url: maybeText,
  }),
  starts_at: wireDateTime,
  ends_at: wireDateTime,
  business_date: wireDate,
  items: z.array(publicBookingItemSchema),
  transport_fee_amount: wireAmount.nullable(),
  subtotal_amount: wireAmount,
  total_amount: wireAmount,
  duration_minutes: z.int(),
  phone_masked: text,
  can_change: z.boolean(),
  change_deadline_at: wireDateTime.nullable(),
  cancelled: z
    .strictObject({
      at: wireDateTime,
      actor: codeOf(BookingCancelActor),
      reason_name_mm: text,
      reason_name_en: maybeText.optional(),
    })
    .nullable()
    .optional(),
  cancel_reasons: z
    .array(
      z.strictObject({
        id: z.uuid(),
        name_mm: text,
        name_en: maybeText,
        requires_note: z.boolean(),
      }),
    )
    .optional(),
  updated_at: wireDateTime,
});

/** OpenAPI `PublicBookingCreated` — the booking and the link built from the token the client sent. */
export const publicBookingCreatedSchema = publicBookingSchema.extend({ manage_url: z.url() });

export type PublicBookingBranch = z.infer<typeof publicBookingBranchSchema>;
export type PublicBookingOptionsDto = z.infer<typeof publicBookingOptionsSchema>;
export type PublicAvailabilityDatesDto = z.infer<typeof publicAvailabilityDatesSchema>;
export type PublicAvailabilitySlotsDto = z.infer<typeof publicAvailabilitySlotsSchema>;
export type PublicAvailabilityNextDto = z.infer<typeof publicAvailabilityNextSchema>;
export type PublicQuoteDto = z.infer<typeof publicQuoteSchema>;
export type PublicBookingDto = z.infer<typeof publicBookingSchema>;
export type PublicBookingCreatedDto = z.infer<typeof publicBookingCreatedSchema>;

/**
 * The phone of a public answer (API-DATA-06 · owner PB-F = A): `09•••••` and the last three digits for a Myanmar
 * mobile number, an empty string for any other number.
 */
export const maskPhonePublic = (e164: E164): string => maskPhone(e164) ?? '';
