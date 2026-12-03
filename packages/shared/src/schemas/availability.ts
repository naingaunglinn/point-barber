import { z } from 'zod';

import { ErrorCode } from '../constants/error-codes.js';
import { LocationType } from '../constants/status.js';
import { CATALOGUE_CODE_PREFIX } from './catalogue-code.js';
import { wireDate, wireDateTime } from './wire.js';

// The availability lookups — P2.AVL.01 – 03 (API Part 2 §3 · OpenAPI Part 2 v1.6 `availabilityDates` /
// `availabilitySlots` / `availabilityNext` · add-availability-lookup design D2 · task 1.2). Queries are plain
// z.object (an unknown member is stripped — CG-API-03); responses are strict. Every query value arrives as
// text on the wire, so numbers are read from digits. The rules that need today, the stored rows or the
// settings (the window, closures, pricing) run in `Availability` (design D3), not here.

/** `item` — `<service_id>` or `<service_id>:<service_variant_id>` (OpenAPI `item`; the quote's item key). */
export const AVAILABILITY_ITEM_PATTERN = /^[0-9a-f-]{36}(:[0-9a-f-]{36})?$/;

/** A repeatable query member (`item=a&item=b`): none → an empty list, one value → a list of one. */
const listOf = (value: unknown): unknown[] => {
  if (value === undefined) return [];
  const list: unknown[] = Array.isArray(value) ? value : [value];
  return list;
};

/** `item`, repeatable, at least one: a missing or malformed item is a 400 `validation` (spec "Availability items"). */
const items = z.preprocess(listOf, z.array(z.string().regex(AVAILABILITY_ITEM_PATTERN)).min(1));

/** A query `location_type` — digits as a string; absent = 1 BRANCH. */
const queryLocation = z.coerce
  .number()
  .pipe(z.literal([LocationType.BRANCH, LocationType.HOME]))
  .default(LocationType.BRANCH);

const catalogue = (code: string): string => `${CATALOGUE_CODE_PREFIX}${code}`;

/**
 * P2.AVL.01 query: `from … to` default to the whole advance window (the function applies the defaults —
 * design D3 step 3). `from` after `to` is refused on `to` (proposal reading 10 — the roster's rule).
 */
export const availabilityDatesQuerySchema = z
  .object({
    branch_id: z.uuid(),
    location_type: queryLocation,
    item: items,
    employee_id: z.uuid().optional(),
    from: wireDate.optional(),
    to: wireDate.optional(),
    exclude_booking_id: z.uuid().optional(),
  })
  .check((ctx) => {
    const { from, to } = ctx.value;
    if (from !== undefined && to !== undefined && to < from) {
      ctx.issues.push({
        code: 'custom',
        message: catalogue(ErrorCode.END_BEFORE_START),
        path: ['to'],
        input: to,
      });
    }
  });

/** P2.AVL.02 query: one `date`. */
export const availabilitySlotsQuerySchema = z.object({
  branch_id: z.uuid(),
  location_type: queryLocation,
  item: items,
  employee_id: z.uuid().optional(),
  date: wireDate,
  exclude_booking_id: z.uuid().optional(),
});

/** P2.AVL.03 query: `employee_id` repeatable; none = every candidate of the window (proposal reading 8). */
export const availabilityNextQuerySchema = z.object({
  branch_id: z.uuid(),
  location_type: queryLocation,
  item: items,
  employee_id: z.preprocess(listOf, z.array(z.uuid())),
});

/** `AvailabilityDate` — one date of the strip; the notices only on a `closed` date. */
export const availabilityDateSchema = z.strictObject({
  date: wireDate,
  state: z.enum(['available', 'full', 'closed']),
  first_slot_at: wireDateTime.nullable().optional(),
  closure_notice_mm: z.string().nullable().optional(),
  closure_notice_en: z.string().nullable().optional(),
});

/** `AvailabilityDates` — P2.AVL.01 (`window` is the advance window — proposal reading 6). */
export const availabilityDatesSchema = z.strictObject({
  branch_id: z.uuid(),
  window: z.strictObject({ from: wireDate, to: wireDate }),
  no_eligible_employee: z.boolean(),
  dates: z.array(availabilityDateSchema),
  next_available_at: wireDateTime.nullable().optional(),
});

/** `AvailabilitySlot` — extends `Slot` (the input of `TimeSlotPicker`) with the block and who is free. */
export const availabilitySlotSchema = z.strictObject({
  starts_at: wireDateTime,
  ends_at: wireDateTime,
  block_starts_at: wireDateTime,
  block_ends_at: wireDateTime,
  employee_ids: z.array(z.uuid()).min(1),
});

/** `AvailabilitySlots` — P2.AVL.02. */
export const availabilitySlotsSchema = z.strictObject({
  date: wireDate,
  slot_interval_minutes: z.int(),
  block_minutes: z.int(),
  duration_minutes: z.int(),
  no_eligible_employee: z.boolean(),
  slots: z.array(availabilitySlotSchema),
  next_available_at: wireDateTime.nullable().optional(),
});

/** `AvailabilityNext` — P2.AVL.03: the next free start per barber (null when there is none). */
export const availabilityNextSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      employee_id: z.uuid(),
      next_available_at: wireDateTime.nullable().optional(),
    }),
  ),
});

export type AvailabilityDatesQuery = z.infer<typeof availabilityDatesQuerySchema>;
export type AvailabilitySlotsQuery = z.infer<typeof availabilitySlotsQuerySchema>;
export type AvailabilityNextQuery = z.infer<typeof availabilityNextQuerySchema>;
export type AvailabilityDate = z.infer<typeof availabilityDateSchema>;
export type AvailabilityDates = z.infer<typeof availabilityDatesSchema>;
export type AvailabilitySlot = z.infer<typeof availabilitySlotSchema>;
export type AvailabilitySlots = z.infer<typeof availabilitySlotsSchema>;
export type AvailabilityNext = z.infer<typeof availabilityNextSchema>;
