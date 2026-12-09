import { z } from 'zod';

import { PUBLIC_ARRAY_MAX } from '../constants/limits.js';
import { LocationType } from '../constants/status.js';
import { AVAILABILITY_ITEM_PATTERN } from './availability.js';
import {
  BookingLimits,
  cancelRequestSchema,
  priceChangeSchema,
  proposedItemSchema,
  rescheduleItemSchema,
} from './booking.js';
import { wireAmount, wireDate, wireDateTime } from './wire.js';

// The manage link — P3.PUB.08 – 12 (add-public-booking-manage design D2 · API Part 3 §11 `PublicRescheduleRequest`,
// `PublicReschedulePreview` · owner MG-A · MG-B · API-PUB-02 · P3-RULE-06 / 10). Requests are plain z.object (an unknown
// member is stripped — CG-API-03: the customer, the phone and the branch are not members, so they cannot be changed);
// answers are strict. The business cap `booking.public_max_services` is a runtime check (422 `too_many_services`), not
// a schema bound: a schema answer would come before the token lookup and the cutoff, against P3-RULE-09's order. The
// schema bound is `PUBLIC_ARRAY_MAX` (owner PB7 ★): above it 400 `validation`.

const addressTextSchema = z.string().trim().max(BookingLimits.ADDRESS_MAX);

const publicLocationSchema = z.literal([LocationType.BRANCH, LocationType.HOME]);

/** A repeatable query member: none → an empty list, one value → a list of one. */
const listOf = (value: unknown): unknown[] => {
  if (value === undefined) return [];
  const list: unknown[] = Array.isArray(value) ? value : [value];
  return list;
};

/**
 * `keep` (a booking item id) and `item` (`service` or `service:variant`), both repeatable and each at most
 * `PUBLIC_ARRAY_MAX`; neither sent = every current item is kept (P3-RULE-06). `employee_id` and `location_type` default
 * to the booking's own, so neither has a default here.
 */
const manageLookupMembers = {
  keep: z.preprocess(listOf, z.array(z.uuid()).max(PUBLIC_ARRAY_MAX)),
  item: z.preprocess(
    listOf,
    z.array(z.string().regex(AVAILABILITY_ITEM_PATTERN)).max(PUBLIC_ARRAY_MAX),
  ),
  employee_id: z.uuid().optional(),
  location_type: z.coerce.number().pipe(publicLocationSchema).optional(),
};

/** P3.PUB.08 query — the date strip of the booking behind the link; `from … to` default to the advance window. */
export const publicManageDatesQuerySchema = z.object({
  ...manageLookupMembers,
  from: wireDate.optional(),
  to: wireDate.optional(),
});

/** P3.PUB.09 query — the slots of one date. */
export const publicManageSlotsQuerySchema = z.object({
  ...manageLookupMembers,
  date: wireDate,
});

const rescheduleMembers = {
  starts_at: wireDateTime,
  employee_id: z.uuid().optional(),
  location_type: publicLocationSchema.optional(),
  home_address: addressTextSchema.nullable().optional(),
  home_address_note: addressTextSchema.nullable().optional(),
  items: z.array(rescheduleItemSchema).min(1).max(PUBLIC_ARRAY_MAX).optional(),
  expected_updated_at: wireDateTime.optional(),
};

/**
 * The checks the staff `RescheduleRequest` makes (P3.BKG.07 / 08): an item id listed twice is one issue on
 * `items[<n>].booking_item_id`, and an address member on a request that itself says BRANCH is one issue on that member.
 */
function checkReschedule(
  body: {
    readonly items?:
      readonly { readonly booking_item_id?: string | null | undefined }[] | undefined;
    readonly location_type?: number | undefined;
    readonly home_address?: string | null | undefined;
    readonly home_address_note?: string | null | undefined;
  },
  ctx: z.RefinementCtx,
): void {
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
}

/**
 * P3.PUB.10 body — `PublicRescheduleRequest` for the preview: `expected_total_amount` is ignored (so it is optional
 * here) and `expected_updated_at` is optional.
 */
export const publicReschedulePreviewRequestSchema = z
  .object({ ...rescheduleMembers, expected_total_amount: wireAmount.optional() })
  .superRefine(checkReschedule);

/**
 * P3.PUB.11 body — `PublicRescheduleRequest` for the confirm: `expected_total_amount` is required (whole MMK, ≥ 0 —
 * the total the customer saw, so a missing one is 400 `validation` naming it); `expected_updated_at` stays optional.
 */
export const publicRescheduleRequestSchema = z
  .object({ ...rescheduleMembers, expected_total_amount: wireAmount })
  .superRefine(checkReschedule);

/** P3.PUB.12 body — `{ reason_id, note? }`, the note at most 1,000 characters (the staff cancel's body). */
export const publicCancelRequestSchema = cancelRequestSchema;

/** `ProposedItem` of the public preview — no `buffer_minutes` member (API-PUB-02). */
const publicProposedItemSchema = proposedItemSchema.omit({ buffer_minutes: true });

/**
 * OpenAPI `PublicReschedulePreview` (P3.PUB.10) — the booking now and as it would be, and what the price does. The
 * barber is `employee_id` (not `booked_employee_id`), and there is no `booking_id`, block or buffer member.
 */
export const publicReschedulePreviewSchema = z.strictObject({
  available: z.boolean(),
  unavailable_reason: z.string().nullable(),
  current: z.strictObject({
    starts_at: wireDateTime,
    ends_at: wireDateTime,
    employee_id: z.uuid(),
    location_type: publicLocationSchema,
    total_amount: wireAmount,
  }),
  proposed: z.strictObject({
    starts_at: wireDateTime,
    ends_at: wireDateTime,
    employee_id: z.uuid(),
    location_type: publicLocationSchema,
    transport_fee_amount: wireAmount.nullable(),
    items: z.array(publicProposedItemSchema),
    removed_item_ids: z.array(z.uuid()),
    total_amount: wireAmount,
  }),
  price_change: priceChangeSchema,
});

export type PublicManageDatesQuery = z.infer<typeof publicManageDatesQuerySchema>;
export type PublicManageSlotsQuery = z.infer<typeof publicManageSlotsQuerySchema>;
export type PublicReschedulePreviewRequest = z.infer<typeof publicReschedulePreviewRequestSchema>;
export type PublicRescheduleRequest = z.infer<typeof publicRescheduleRequestSchema>;
export type PublicCancelRequest = z.infer<typeof publicCancelRequestSchema>;
export type PublicReschedulePreviewDto = z.infer<typeof publicReschedulePreviewSchema>;
