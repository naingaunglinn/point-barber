import { z } from 'zod';

import { ErrorCode } from '../constants/error-codes.js';
import { DayPortion, LeaveStatus } from '../constants/status.js';
import { plusDays } from '../time/business-date.js';
import type { BusinessDate } from '../time/instant.js';
import { CATALOGUE_CODE_PREFIX } from './catalogue-code.js';
import { listQuerySchema } from './list-query.js';
import type { FieldError } from './problem.js';
import { codeOf, repeated, wireDate, wireDateTime } from './wire.js';

// add-leave-requests — P2.LV.01 – 09 (API Part 2 v1.6 · OpenAPI 1.6.0 `Leave*` · `AffectedBooking` · design D8).
// Request objects are plain z.object: an unknown member is stripped (CG-API-03). The limits are the DB
// columns (`leaves.reason`, `decision_note` — D-DB-04, free text capped by the API).

export const LeaveLimits = { REASON_MAX: 1000, NOTE_MAX: 500 } as const;

/** Blank after trimming → null (spec "Dates and day portion of a leave": a blank reason is stored as null). */
const blankAsNull = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? null : value;

const reason = z
  .preprocess(blankAsNull, z.string().trim().max(LeaveLimits.REASON_MAX).nullable())
  .optional();
const dayPortion = codeOf(DayPortion);
const leaveStatus = codeOf(LeaveStatus);

/** The end before the start (LR3): the issue sits at `end_date`, the catalogue code `end_before_start`. */
function endBeforeStart(ctx: {
  value: { start_date?: string; end_date?: string };
  issues: z.core.$ZodRawIssue[];
}) {
  const { start_date: start, end_date: end } = ctx.value;
  if (start === undefined || end === undefined) return;
  // `YYYY-MM-DD` texts sort as dates; a text that is no date has its own issue.
  if (!wireDate.safeParse(start).success || !wireDate.safeParse(end).success) return;
  if (end < start) {
    ctx.issues.push({
      code: 'custom',
      message: `${CATALOGUE_CODE_PREFIX}${ErrorCode.END_BEFORE_START}`,
      path: ['end_date'],
      input: end,
    });
  }
}

/** The `to` before `from` refusal of the list range (LR3): the issue sits at `to`. */
function toBeforeFrom(ctx: {
  value: { from?: string; to?: string };
  issues: z.core.$ZodRawIssue[];
}) {
  const { from, to } = ctx.value;
  if (from === undefined || to === undefined) return;
  if (!wireDate.safeParse(from).success || !wireDate.safeParse(to).success) return;
  if (to < from) {
    ctx.issues.push({
      code: 'custom',
      message: `${CATALOGUE_CODE_PREFIX}${ErrorCode.END_BEFORE_START}`,
      path: ['to'],
      input: to,
    });
  }
}

/**
 * P2.LV.03 body — OpenAPI `LeaveCreate`. `employee_id` absent or null = the caller's own employee;
 * `day_portion` is required (no default — OpenAPI 1.6.0). The 7-day look-back depends on today and is
 * `leaveStartRule` of the write, not a schema rule (D8); "half a day over two dates" is the write's 422.
 */
export const leaveCreateSchema = z
  .object({
    employee_id: z.uuid().nullable().optional(),
    leave_type_id: z.uuid(),
    start_date: wireDate,
    end_date: wireDate,
    day_portion: dayPortion,
    reason,
  })
  .check(endBeforeStart);

/**
 * P2.LV.05 body — OpenAPI `LeaveUpdate`: the create members except `employee_id`, all optional, and
 * `expected_updated_at` required (compared to the millisecond — wave-1 D6).
 */
export const leaveUpdateSchema = z
  .object({
    leave_type_id: z.uuid().optional(),
    start_date: wireDate.optional(),
    end_date: wireDate.optional(),
    day_portion: dayPortion.optional(),
    reason,
    expected_updated_at: wireDateTime,
  })
  .check(endBeforeStart);

/** P2.LV.06 body — `{ note? }`, audit only. */
export const leaveCancelSchema = z.object({
  note: z.string().trim().max(LeaveLimits.NOTE_MAX).optional(),
});

/** P2.LV.07 body — `{ decision_note? }`. */
export const leaveApproveSchema = z.object({
  decision_note: z.string().trim().max(LeaveLimits.NOTE_MAX).optional(),
});

/** P2.LV.08 body — `{ decision_note }`, 1 – 500 characters: missing → `invalid_type`, empty → `too_small`. */
export const leaveRejectSchema = z.object({
  decision_note: z.string().trim().min(1).max(LeaveLimits.NOTE_MAX),
});

/** `status` repeatable 0 – 3, digits only, so `?status=` is a 400 and never status 0; none = all. */
const statuses = repeated(z.string().regex(/^\d+$/).transform(Number).pipe(leaveStatus)).optional();

/**
 * P2.LV.01 query: `branch_id`, `employee_id`, `status` (repeatable), `from` / `to` (`to` before `from` →
 * `end_before_start` on `to`), `cursor`, `limit` 1 – 100 (default 25).
 */
export const leavesQuerySchema = listQuerySchema
  .extend({
    branch_id: z.uuid().optional(),
    employee_id: z.uuid().optional(),
    status: statuses,
    from: wireDate.optional(),
    to: wireDate.optional(),
  })
  .check(toBeforeFrom);

/** P2.LV.02 query: `status`, `cursor`, `limit`. */
export const myLeavesQuerySchema = listQuerySchema.extend({ status: statuses });

// ———— the start bound (D8 · P2.LV.03 · P2.LV.05 · D-PLT-15 · LR3) ————

/** A leave may start at most this many days before today. */
export const LEAVE_LOOKBACK_DAYS = 7;

/** The earliest `start_date` a create or an edit that changes it accepts: today − 7 days. */
export function leaveEarliestStart(today: BusinessDate): BusinessDate {
  return plusDays(today, -LEAVE_LOOKBACK_DAYS);
}

/**
 * `start_date` before `earliestStart` → the field error `too_small` with `params.minimum` (answered as 400
 * `validation` in the same envelope as a schema issue); the bound depends on today, so it is no static schema
 * rule. `YYYY-MM-DD` texts sort as dates. The form applies the same bound as the date picker's minimum.
 */
export function leaveStartRule(
  startDate: BusinessDate,
  earliestStart: BusinessDate,
): FieldError | null {
  return startDate < earliestStart
    ? { field: 'start_date', code: 'too_small', params: { minimum: earliestStart } }
    : null;
}

// ———— responses ————

/**
 * OpenAPI Part 2 `AffectedBooking` (`leave…` in code: Part 8 has its own), strict: a BOOKED booking inside
 * the leave (`status` is always 1 — P2-RULE-09);
 * the approver opens it by `booking_id` (D-BKG-19).
 */
export const leaveAffectedBookingSchema = z.strictObject({
  booking_id: z.uuid(),
  branch_id: z.uuid(),
  starts_at: wireDateTime,
  ends_at: wireDateTime,
  customer_name: z.string(),
  status: z.literal(1),
});

/**
 * OpenAPI `Leave` + `leave_type` and `employee` (owner LR6: the names, also for an archived type), strict.
 * `affected_bookings` comes with create, read-one and approve only; `updated_at` with its milliseconds is
 * the value a client echoes as `expected_updated_at`.
 */
export const leaveSchema = z.strictObject({
  id: z.uuid(),
  employee_id: z.uuid(),
  employee: z.strictObject({
    id: z.uuid(),
    name_mm: z.string(),
    name_en: z.string().nullable(),
  }),
  leave_type_id: z.uuid(),
  leave_type: z.strictObject({
    id: z.uuid(),
    name_mm: z.string(),
    name_en: z.string().nullable(),
    is_paid: z.boolean(),
  }),
  start_date: wireDate,
  end_date: wireDate,
  day_portion: dayPortion,
  status: leaveStatus,
  reason: z.string().nullable(),
  requested_by_user_id: z.uuid(),
  decided_by_user_id: z.uuid().nullable(),
  decided_at: wireDateTime.nullable(),
  decision_note: z.string().nullable(),
  cancelled_by_user_id: z.uuid().nullable(),
  cancelled_at: wireDateTime.nullable(),
  affected_bookings: z.array(leaveAffectedBookingSchema).optional(),
  created_at: wireDateTime,
  updated_at: wireDateTime,
});

/** OpenAPI `LeavePage` — `{ items, next_cursor, total }` (API-DATA-08); `total` is always null here. */
export const leavePageSchema = z.strictObject({
  items: z.array(leaveSchema),
  next_cursor: z.string().nullable(),
  total: z.int().nullable(),
});

export type LeaveCreateBody = z.infer<typeof leaveCreateSchema>;
export type LeaveUpdateBody = z.infer<typeof leaveUpdateSchema>;
export type LeaveCancelBody = z.infer<typeof leaveCancelSchema>;
export type LeaveApproveBody = z.infer<typeof leaveApproveSchema>;
export type LeaveRejectBody = z.infer<typeof leaveRejectSchema>;
export type LeavesQuery = z.infer<typeof leavesQuerySchema>;
export type MyLeavesQuery = z.infer<typeof myLeavesQuerySchema>;
export type LeaveAffectedBooking = z.infer<typeof leaveAffectedBookingSchema>;
export type Leave = z.infer<typeof leaveSchema>;
export type LeavePage = z.infer<typeof leavePageSchema>;
