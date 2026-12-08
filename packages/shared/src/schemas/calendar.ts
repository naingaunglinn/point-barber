import { z } from 'zod';

import { ErrorCode } from '../constants/error-codes.js';
import { BookingChannel, BookingStatus, LocationType } from '../constants/status.js';
import { plusDays } from '../time/business-date.js';
import { CATALOGUE_CODE_PREFIX } from './catalogue-code.js';
import { codeOf, wireDate, wireDateTime } from './wire.js';

// add-booking-calendar — P3.BKG.02, the calendar feed (API Part 3 v1.4 · OpenAPI Part 3 `calendarBookings` and
// `CalendarBooking` · API-ERR-03 · API-DATA-03 · D-PLT-15 · design D2). The query is a plain schema (CG-API-03);
// the item is strict: no phone, no address, no customer id and no amount member exists (P3-RULE-11).

/** `to` is at most `from` + 42 days (OpenAPI "≤ 42 days after from") — 43 dates. */
export const CALENDAR_MAX_DAYS = 42;

/**
 * The query: `from` / `to` business dates with `from` ≤ `to` ≤ `from` + 42 days, `branch_id` or `employee_id`
 * (both may be sent), `include_cancelled` (default false). A failed rule is an issue on `to` (`end_before_start`
 * for `to` < `from`, `too_big` past the limit) or on `branch_id` when neither id is sent (proposal reading 2).
 */
export const calendarBookingsQuerySchema = z
  .object({
    branch_id: z.uuid().optional(),
    employee_id: z.uuid().optional(),
    from: wireDate,
    to: wireDate,
    include_cancelled: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
  })
  .check((ctx) => {
    const { branch_id: branchId, employee_id: employeeId, from, to } = ctx.value;
    // Zod 4 runs an object's checks after a member issue: compare only two well-formed dates.
    const datesOk = wireDate.safeParse(from).success && wireDate.safeParse(to).success;
    if (datesOk && to < from) {
      ctx.issues.push({
        code: 'custom',
        message: `${CATALOGUE_CODE_PREFIX}${ErrorCode.END_BEFORE_START}`,
        path: ['to'],
        input: to,
      });
    } else if (datesOk && to > plusDays(from, CALENDAR_MAX_DAYS)) {
      ctx.issues.push({
        code: 'too_big',
        origin: 'number',
        maximum: CALENDAR_MAX_DAYS,
        inclusive: true,
        path: ['to'],
        input: to,
      });
    }
    if (branchId === undefined && employeeId === undefined) {
      ctx.issues.push({ code: 'custom', path: ['branch_id'], input: undefined });
    }
  });

export type CalendarBookingsQuery = z.infer<typeof calendarBookingsQuerySchema>;

const blockMembers = {
  branch_id: z.uuid(),
  booked_employee_id: z.uuid(),
  block_starts_at: wireDateTime,
  block_ends_at: wireDateTime,
};

/** A booking inside the caller's read scope: every member set (`redacted` = false). */
const wholeItemSchema = z.strictObject({
  id: z.uuid(),
  ...blockMembers,
  customer_name: z.string(),
  starts_at: wireDateTime,
  ends_at: wireDateTime,
  status: codeOf(BookingStatus),
  channel: codeOf(BookingChannel),
  location_type: codeOf(LocationType),
  services_label_mm: z.string().nullable(),
  services_label_en: z.string().nullable(),
  redacted: z.literal(false),
});

/** A booking outside the read scope: the four block members only, the rest null (proposal reading 8). */
const redactedItemSchema = z.strictObject({
  id: z.null(),
  ...blockMembers,
  customer_name: z.null(),
  starts_at: z.null(),
  ends_at: z.null(),
  status: z.null(),
  channel: z.null(),
  location_type: z.null(),
  services_label_mm: z.null(),
  services_label_en: z.null(),
  redacted: z.literal(true),
});

/** OpenAPI `CalendarBooking` — 14 members; `redacted` tells the two shapes apart. */
export const calendarBookingSchema = z.discriminatedUnion('redacted', [
  wholeItemSchema,
  redactedItemSchema,
]);

/** The 200 answer of P3.BKG.02. */
export const calendarBookingsSchema = z.strictObject({ items: z.array(calendarBookingSchema) });

export type CalendarBookingDto = z.infer<typeof calendarBookingSchema>;
export type CalendarBookingsDto = z.infer<typeof calendarBookingsSchema>;
