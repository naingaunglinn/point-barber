import { z } from 'zod';

import {
  BookingCancelActor,
  BookingChannel,
  BookingStatus,
  CustomerStatus,
  LocationType,
} from '../constants/status.js';
import { ErrorCode } from '../constants/error-codes.js';
import { AVAILABILITY_ITEM_PATTERN } from './availability.js';
import { CATALOGUE_CODE_PREFIX } from './catalogue-code.js';
import { customerNameSchema, customerPhoneSchema } from './customers.js';
import { listQuerySchema } from './list-query.js';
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

// add-booking-list — P3.BKG.01 (API Part 3 v1.4 §4 · §11 · OpenAPI Part 3 `bookingList`, `BookingListItem` ·
// API-ERR-03 · API-DATA-08 · design D3 · owners BL1 – BL4).

/** `q` of the list: the customer's name or phone, at most 255 characters after trimming (owner BL1 · CG-API-03). */
export const BOOKING_LIST_QUERY_MAX = 255;

/**
 * A repeatable code filter (`status=1` once, or `status=0&status=1`). Anything outside the named set — a blank
 * value included — is one `invalid_value` issue on the parameter itself, so the answer names `status`, not
 * `status[0]` (spec "A bad bookings list parameter is refused with its name"). A value sent twice counts once.
 */
function repeatedCodes<const T extends Record<string, number>>(set: T) {
  const code = codeOf(set);
  const allowed: readonly number[] = Object.values(set);
  return z.union([z.string(), z.array(z.string())]).transform((value, ctx) => {
    const texts = typeof value === 'string' ? [value] : value;
    const codes: z.infer<typeof code>[] = [];
    for (const text of texts) {
      const parsed = /^\d+$/.test(text) ? code.safeParse(Number(text)) : undefined;
      if (parsed === undefined || !parsed.success) {
        ctx.issues.push({ code: 'invalid_value', values: [...allowed], input: value });
        return z.NEVER;
      }
      if (!codes.includes(parsed.data)) codes.push(parsed.data);
    }
    return codes;
  });
}

/**
 * P3.BKG.01 query: every filter optional and AND-ed. `from` / `to` are business dates that take their defaults in
 * the service (today, today + the booking window — they need the clock and a setting), so only a `from` after a
 * sent `to` is refused here, on `to`; the service checks the same once the defaults are applied (design D3).
 * `q` is trimmed (blank = absent).
 */
export const bookingListQuerySchema = listQuerySchema
  .extend({
    branch_id: z.uuid().optional(),
    employee_id: z.uuid().optional(),
    customer_id: z.uuid().optional(),
    status: repeatedCodes(BookingStatus).optional(),
    channel: repeatedCodes(BookingChannel).optional(),
    location_type: repeatedCodes(LocationType).optional(),
    from: wireDate.optional(),
    to: wireDate.optional(),
    q: z
      .string()
      .trim()
      .max(BOOKING_LIST_QUERY_MAX)
      .transform((text) => (text === '' ? undefined : text))
      .optional(),
    sort: z.enum(['starts_at', '-starts_at']).default('starts_at'),
  })
  .superRefine((query, ctx) => {
    if (query.from !== undefined && query.to !== undefined && query.from > query.to) {
      ctx.addIssue({ code: 'custom', path: ['to'], message: '`to` is before `from`' });
    }
  });

export type BookingListQuery = z.infer<typeof bookingListQuerySchema>;

/** The filter of P3.BKG.01 without paging — what a screen or `useBookings` holds (design D6). */
export type BookingListFilter = Partial<Omit<BookingListQuery, 'cursor' | 'limit'>>;

/**
 * OpenAPI `BookingListItem` — one row of the list: the times, the customer's name for this booking, the services
 * and the computed total (P3-RULE-05). No phone, no home address or note, no cancel reason (proposal reading 1).
 */
export const bookingListItemSchema = z.strictObject({
  id: z.uuid(),
  branch_id: z.uuid(),
  business_date: wireDate,
  starts_at: wireDateTime,
  ends_at: wireDateTime,
  customer_id: z.uuid(),
  customer_name: z.string(),
  services_label_mm: z.string(),
  services_label_en: z.string().nullable(),
  booked_employee: employeeRefSchema,
  channel: codeOf(BookingChannel),
  location_type: codeOf(LocationType),
  status: codeOf(BookingStatus),
  total_amount: wireAmount,
});

/** The answer of P3.BKG.01; `total` is always a number here (the shared `CursorPage` shape allows null). */
export const bookingListPageSchema = z.strictObject({
  items: z.array(bookingListItemSchema),
  next_cursor: z.string().nullable(),
  total: z.int().min(0).nullable(),
});

export type BookingListItem = z.infer<typeof bookingListItemSchema>;
export type BookingListPage = z.infer<typeof bookingListPageSchema>;

// add-booking-reschedule-cancel — P3.BKG.07 · 08 · 09 · 11 · 12 (OpenAPI Part 3 `RescheduleRequest`, `RescheduleItem`,
// `ReschedulePreview`, `CancelRequest` · design D3 · D5 · RC-1 ★ · API-ERR-03). Request objects are plain z.object: the
// branch, the customer and the phone are not members, so a request that sends one has it stripped.

/** `RescheduleItem` — an existing item by `booking_item_id` (kept / changed), or a new one without it (added). */
export const rescheduleItemSchema = z.object({
  booking_item_id: z.uuid().nullable().optional(),
  service_id: z.uuid(),
  service_variant_id: z.uuid().nullable().optional(),
});

/**
 * P3.BKG.07 / 08 body. `items` omitted = every current item is kept; an empty list is `too_small` on `items`. A
 * `booking_item_id` listed twice is one issue on `items[<n>].booking_item_id` (n = its second place — RC-1 ★), so the
 * preview and the confirm agree. An address member on a request that itself says BRANCH is one issue on that member; a
 * request without `location_type` takes the booking's, which only the planner knows (design D5).
 */
export const rescheduleRequestSchema = z
  .object({
    starts_at: wireDateTime,
    booked_employee_id: z.uuid().optional(),
    location_type: codeOf(LocationType).optional(),
    home_address: addressTextSchema.nullable().optional(),
    home_address_note: addressTextSchema.nullable().optional(),
    items: z.array(rescheduleItemSchema).min(1).optional(),
    expected_total_amount: wireAmount.nullable().optional(),
    expected_updated_at: wireDateTime,
  })
  .superRefine((body, ctx) => {
    const seen = new Set<string>();
    (body.items ?? []).forEach((item, index) => {
      const id = item.booking_item_id;
      if (id === undefined || id === null) return;
      if (seen.has(id)) {
        ctx.addIssue({ code: 'custom', input: id, path: ['items', index, 'booking_item_id'] });
      }
      seen.add(id);
    });
    if (body.location_type !== LocationType.BRANCH) return;
    for (const member of ['home_address', 'home_address_note'] as const) {
      const value = body[member];
      if (value !== undefined && value !== null) {
        ctx.addIssue({ code: 'custom', input: value, path: [member] });
        return;
      }
    }
  });

/** A repeatable query member: none → an empty list, one value → a list of one. */
const listOf = (value: unknown): unknown[] => {
  if (value === undefined) return [];
  const list: unknown[] = Array.isArray(value) ? value : [value];
  return list;
};

/**
 * The shared members of P3.BKG.11 / 12: `keep` (a booking item id, repeatable) and `item` (`service` or
 * `service:variant`, repeatable); none of the two = every current item is kept. `employee_id` and `location_type`
 * default to the booking's, so neither has a default here.
 */
const rescheduleAvailabilityMembers = {
  keep: z.preprocess(listOf, z.array(z.uuid())),
  item: z.preprocess(listOf, z.array(z.string().regex(AVAILABILITY_ITEM_PATTERN))),
  employee_id: z.uuid().optional(),
  location_type: z.coerce
    .number()
    .pipe(z.literal([LocationType.BRANCH, LocationType.HOME]))
    .optional(),
};

/** P3.BKG.11 query — the date strip; `from … to` default to the advance window. */
export const rescheduleDatesQuerySchema = z
  .object({ ...rescheduleAvailabilityMembers, from: wireDate.optional(), to: wireDate.optional() })
  .check((ctx) => {
    const { from, to } = ctx.value;
    if (from !== undefined && to !== undefined && to < from) {
      ctx.issues.push({
        code: 'custom',
        message: `${CATALOGUE_CODE_PREFIX}${ErrorCode.END_BEFORE_START}`,
        path: ['to'],
        input: to,
      });
    }
  });

/** P3.BKG.12 query — the slots of one date. */
export const rescheduleSlotsQuerySchema = z.object({
  ...rescheduleAvailabilityMembers,
  date: wireDate,
});

/** P3.BKG.09 body: the reason is required; `note` is at most 1,000 characters (a missing note on a `requires_note` reason is the domain's 400). */
export const cancelRequestSchema = z.object({
  reason_id: z.uuid(),
  note: z.string().max(1_000).nullable().optional(),
});

/** OpenAPI `ProposedItem` — `reason` says why the row has its price (RC-1 ★ · design D3). */
export const proposedItemSchema = z.strictObject({
  booking_item_id: z.uuid().nullable(),
  service_id: z.uuid(),
  service_variant_id: z.uuid().nullable(),
  unit_price_amount: wireAmount,
  duration_minutes: z.int().min(0),
  buffer_minutes: z.int().min(0),
  repriced: z.boolean(),
  reason: z.enum(['kept', 'changed', 'added', 'barber_or_location_changed']),
});

/** OpenAPI `PriceChange`. */
export const priceChangeSchema = z.strictObject({
  old_total_amount: wireAmount,
  new_total_amount: wireAmount,
  reason: z.enum(['time_only', 'items_changed', 'barber_or_location_changed']),
});

/** OpenAPI `ReschedulePreview` — the booking now, the booking as it would be, and what the price does. */
export const reschedulePreviewSchema = z.strictObject({
  booking_id: z.uuid(),
  available: z.boolean(),
  unavailable_reason: z.string().nullable(),
  current: z.strictObject({
    starts_at: wireDateTime,
    ends_at: wireDateTime,
    booked_employee_id: z.uuid(),
    location_type: codeOf(LocationType),
    total_amount: wireAmount,
  }),
  proposed: z.strictObject({
    starts_at: wireDateTime,
    ends_at: wireDateTime,
    block_starts_at: wireDateTime,
    block_ends_at: wireDateTime,
    booked_employee_id: z.uuid(),
    location_type: codeOf(LocationType),
    transport_fee_amount: wireAmount.nullable(),
    items: z.array(proposedItemSchema),
    removed_item_ids: z.array(z.uuid()),
    total_amount: wireAmount,
  }),
  price_change: priceChangeSchema,
});

export type RescheduleItem = z.infer<typeof rescheduleItemSchema>;
export type RescheduleRequest = z.infer<typeof rescheduleRequestSchema>;
export type CancelRequest = z.infer<typeof cancelRequestSchema>;
export type RescheduleDatesQuery = z.infer<typeof rescheduleDatesQuerySchema>;
export type RescheduleSlotsQuery = z.infer<typeof rescheduleSlotsQuerySchema>;
export type ReschedulePreviewDto = z.infer<typeof reschedulePreviewSchema>;
