import { z } from 'zod';

import {
  CATALOGUE_CODE_PREFIX,
  ClientMessageCode,
  DayPortion,
  type Leave,
  type LeaveCreateBody,
  type LeaveUpdateBody,
  leaveCreateSchema,
  leaveUpdateSchema,
} from '@point/shared';

// add-leave-requests — the request form's values and the bodies they become (P2.LV.03 / 05 · AD-FORM-03 /
// 04 · design D8 · D10). Every value is its input's text or choice; the body is checked by the API's own
// schema, so the form shows the messages the API would send on the same members. An edit sends only the
// members whose input changed, and `expected_updated_at` (API-IDEM-04 — the value the leave was read with).

/** `day_portion` as the form's choice. */
export const PORTION = {
  FULL: String(DayPortion.FULL),
  MORNING: String(DayPortion.MORNING),
  AFTERNOON: String(DayPortion.AFTERNOON),
} as const;
type Portion = (typeof PORTION)[keyof typeof PORTION];

export interface LeaveFormValues {
  /** The employee of an on-behalf request; '' = not chosen (own leave: unused). */
  employee_id: string;
  leave_type_id: string;
  start_date: string;
  end_date: string;
  day_portion: Portion;
  reason: string;
}

export function emptyLeaveValues(): LeaveFormValues {
  return {
    employee_id: '',
    leave_type_id: '',
    start_date: '',
    end_date: '',
    day_portion: PORTION.FULL,
    reason: '',
  };
}

const portionOf = (code: number): Portion =>
  code === DayPortion.MORNING
    ? PORTION.MORNING
    : code === DayPortion.AFTERNOON
      ? PORTION.AFTERNOON
      : PORTION.FULL;

/** The inputs of a stored leave. */
export function leaveValues(leave: Leave): LeaveFormValues {
  return {
    employee_id: leave.employee_id,
    leave_type_id: leave.leave_type_id,
    start_date: leave.start_date,
    end_date: leave.end_date,
    day_portion: portionOf(leave.day_portion),
    reason: leave.reason ?? '',
  };
}

const blank = (text: string) => text.trim() === '';

/**
 * P2.LV.03: a missing choice or date leaves its member out, so the schema asks for it; a half day over two
 * dates is the API's 422 `half_day_single_date`, which the form prevents by disabling the halves.
 */
export function createBody(values: LeaveFormValues, onBehalf: boolean): Record<string, unknown> {
  return {
    ...(onBehalf && !blank(values.employee_id) ? { employee_id: values.employee_id } : {}),
    ...(blank(values.leave_type_id) ? {} : { leave_type_id: values.leave_type_id }),
    ...(blank(values.start_date) ? {} : { start_date: values.start_date }),
    ...(blank(values.end_date) ? {} : { end_date: values.end_date }),
    day_portion: Number(values.day_portion),
    ...(blank(values.reason) ? {} : { reason: values.reason }),
  };
}

/** P2.LV.05: the changed members — a cleared reason is null — and `expected_updated_at`. */
export function updateBody(
  values: LeaveFormValues,
  stored: LeaveFormValues,
  expectedUpdatedAt: string,
): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (values.leave_type_id !== stored.leave_type_id) body.leave_type_id = values.leave_type_id;
  if (values.start_date !== stored.start_date && !blank(values.start_date))
    body.start_date = values.start_date;
  if (values.end_date !== stored.end_date && !blank(values.end_date))
    body.end_date = values.end_date;
  if (values.day_portion !== stored.day_portion) body.day_portion = Number(values.day_portion);
  if (values.reason !== stored.reason) body.reason = blank(values.reason) ? null : values.reason;
  body.expected_updated_at = expectedUpdatedAt;
  return body;
}

/**
 * The request form's schema: the inputs → the body → `leaveCreateSchema`. A request for someone needs the
 * employee chosen: an absent `employee_id` means the caller's own leave (D4), so the form must never send
 * a request for someone without it.
 */
export function createFormSchema(onBehalf: boolean): z.ZodType<LeaveCreateBody, LeaveFormValues> {
  const target = onBehalf
    ? leaveCreateSchema.check((ctx) => {
        if (ctx.value.employee_id === undefined || ctx.value.employee_id === null) {
          ctx.issues.push({
            code: 'custom',
            message: `${CATALOGUE_CODE_PREFIX}${ClientMessageCode.REQUIRED}`,
            path: ['employee_id'],
            input: undefined,
          });
        }
      })
    : leaveCreateSchema;
  return z
    .custom<LeaveFormValues>()
    .transform((values): unknown => createBody(values, onBehalf))
    .pipe(target);
}

/** The edit form's schema for one stored leave: the changed members → `leaveUpdateSchema`. */
export function updateFormSchema(
  stored: LeaveFormValues,
  expectedUpdatedAt: string,
): z.ZodType<LeaveUpdateBody, LeaveFormValues> {
  return z
    .custom<LeaveFormValues>()
    .transform((values): unknown => updateBody(values, stored, expectedUpdatedAt))
    .pipe(leaveUpdateSchema);
}
