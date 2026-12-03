import { z } from 'zod';

import { ErrorCode } from '../constants/error-codes.js';
import {
  AttendanceExceptionStatus,
  AttendanceExceptionType,
  AttendanceMethod,
  ClockOutSource,
  ManualReason,
} from '../constants/status.js';

import { CATALOGUE_CODE_PREFIX } from './catalogue-code.js';
import { warningSchema } from './sales.js';
import { codeOf, userRefSchema, wireDate, wireDateTime } from './wire.js';

// add-attendance-clock — the own clock, P5.ATT.01 – 04, and the branch QR, P5.QR.01 – 03 (API Part 5 §10 /
// §13 · OpenAPI Part 5 `ClockInRequest`, `ClockOutRequest`, `AttendanceRecord`, `AttendanceStatus`,
// `AttendanceQr`). A request carries no employee and no time: the session is the employee and the
// server's clock is the time (D-ATT-06 · P5-RULE-13), so an extra member is stripped, never read.

/** The longest own-attendance range: 31 dates, both ends included (AC5 ★ · design D8a · CG-PERF-02). */
export const MY_ATTENDANCE_MAX_DATES = 31;
/** A token is 43 base64url characters (32 bytes — P5-RULE-17); the API accepts 43 – 64 (OpenAPI). */
export const QR_TOKEN_MIN_LENGTH = 43;
export const QR_TOKEN_MAX_LENGTH = 64;
/** The most history entries of P5.QR.01 (AC5 ★ — CG-PERF-02). */
export const QR_HISTORY_MAX = 50;
/** The optional reason of a revoke, as `ReasonBody` limits it elsewhere. */
export const QR_REVOKE_REASON_MAX = 1000;

/** The phone's position: required on every self clock-in and clock-out (DB attendance_records_method_fields_chk). */
const position = {
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracy_meters: z.number().min(0),
};

/** P5.ATT.02 body. */
export const clockInSchema = z.object({
  qr_token: z.string().min(QR_TOKEN_MIN_LENGTH).max(QR_TOKEN_MAX_LENGTH),
  ...position,
});

/** P5.ATT.03 body — a button and the position, no QR (owner C10). */
export const clockOutSchema = z.object(position);

/** Inclusive date count of `from` … `to` (both `YYYY-MM-DD`), over UTC midnights — no zone maths. */
function datesIn(from: string, to: string): number {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
}

/**
 * P5.ATT.04 query: `from` … `to`, both optional (the API defaults them to the first of this month and
 * today). Both refusals are on `to`: before `from` → `end_before_start`; a 32nd date → the Zod issue
 * `too_big` with maximum 31 (AC5 ★).
 */
export const myAttendanceQuerySchema = z
  .object({ from: wireDate.optional(), to: wireDate.optional() })
  .check((ctx) => {
    const { from, to } = ctx.value;
    if (from === undefined || to === undefined) return;
    if (to < from) {
      ctx.issues.push({
        code: 'custom',
        message: `${CATALOGUE_CODE_PREFIX}${ErrorCode.END_BEFORE_START}`,
        path: ['to'],
        input: to,
      });
    } else if (datesIn(from, to) > MY_ATTENDANCE_MAX_DATES) {
      ctx.issues.push({
        code: 'too_big',
        origin: 'number',
        maximum: MY_ATTENDANCE_MAX_DATES,
        inclusive: true,
        path: ['to'],
        input: to,
      });
    }
  });

/** P5.QR.03 body: the reason is optional and goes to the audit row only. */
export const attendanceQrRevokeSchema = z.object({
  reason: z.string().max(QR_REVOKE_REASON_MAX).nullish(),
});

export type ClockInBody = z.infer<typeof clockInSchema>;
export type ClockOutBody = z.infer<typeof clockOutSchema>;
export type MyAttendanceQuery = z.infer<typeof myAttendanceQuerySchema>;
export type AttendanceQrRevokeBody = z.infer<typeof attendanceQrRevokeSchema>;

// Responses (OpenAPI Part 5). The contract requires only the members of `AttendanceRecord.required`;
// the presenter always sends the nullable ones too, so they are required here; the four coordinates
// are sent only to whom P5-RULE-13 allows, so they stay optional.

const shiftRef = z.strictObject({ id: z.uuid(), starts_at: wireDateTime, ends_at: wireDateTime });

const exceptionBrief = z.strictObject({
  id: z.uuid(),
  exception_type: codeOf(AttendanceExceptionType),
  status: codeOf(AttendanceExceptionStatus),
  minutes: z.int().nullable().optional(),
});

const coordinate = z.number().nullable().optional();

/** `AttendanceRecord` (P5.ATT.02 – 04). */
export const attendanceRecordSchema = z.strictObject({
  id: z.uuid(),
  employee: z.strictObject({
    id: z.uuid(),
    display_name: z.string(),
    employee_code: z.string().nullable().optional(),
  }),
  branch_id: z.uuid(),
  business_date: wireDate,
  clock_in_at: wireDateTime,
  clock_out_at: wireDateTime.nullable(),
  method: codeOf(AttendanceMethod),
  clock_out_source: codeOf(ClockOutSource).nullable(),
  shift: shiftRef.nullable(),
  late_minutes: z.int(),
  early_leave_minutes: z.int(),
  worked_minutes: z.int().nullable(),
  clock_in_distance_meters: z.int().nullable(),
  clock_out_distance_meters: z.int().nullable(),
  clock_in_latitude: coordinate,
  clock_in_longitude: coordinate,
  clock_out_latitude: coordinate,
  clock_out_longitude: coordinate,
  device_label: z.string().nullable(),
  manual_reason: codeOf(ManualReason).nullable(),
  manual_note: z.string().nullable(),
  entered_by: userRefSchema.nullable(),
  corrected_at: wireDateTime.nullable(),
  corrected_by: userRefSchema.nullable(),
  correction_reason: z.string().nullable(),
  voided_at: wireDateTime.nullable(),
  voided_by: userRefSchema.nullable(),
  void_reason: z.string().nullable(),
  exceptions: z.array(exceptionBrief),
  warnings: z.array(warningSchema),
  created_at: wireDateTime,
  updated_at: wireDateTime,
});

/** `AttendanceStatus` (P5.ATT.01): the clock screen's mode, open record, today's blocks and branches. */
export const attendanceStatusSchema = z.strictObject({
  mode: z.strictObject({
    qr_required: z.boolean(),
    gps_required: z.boolean(),
    manual_only: z.boolean(),
    max_gps_accuracy_meters: z.int(),
  }),
  open_record: attendanceRecordSchema.nullable(),
  today_blocks: z.array(
    z.strictObject({
      branch_id: z.uuid(),
      starts_at: wireDateTime,
      ends_at: wireDateTime,
      shift_ids: z.array(z.uuid()),
    }),
  ),
  branches: z.array(
    z.strictObject({
      id: z.uuid(),
      name_mm: z.string(),
      name_en: z.string().nullable().optional(),
      radius_meters: z.int(),
      has_location: z.boolean(),
    }),
  ),
});

/** `AttendanceQr` (P5.QR.01 – 03): the active token with its poster address, and the history without values. */
export const attendanceQrSchema = z.strictObject({
  branch_id: z.uuid(),
  active: z
    .strictObject({
      id: z.uuid(),
      token: z.string(),
      qr_payload: z.string(),
      created_at: wireDateTime,
      created_by: userRefSchema,
    })
    .nullable(),
  history: z.array(
    z.strictObject({
      id: z.uuid(),
      created_at: wireDateTime,
      created_by: userRefSchema,
      revoked_at: wireDateTime.nullable(),
      revoked_by: userRefSchema.nullable(),
    }),
  ),
});

/** What an exception costs in payroll (P5-RULE-16 · F-P5-05): OPEN and CONFIRMED are deducted, INCOMPLETE never. */
export const payrollEffect = z.enum(['deducted', 'not_deducted', 'not_deductible']);

/** `AttendanceException` (P5.ATT.04 — the caller's own exceptions, with their status and payroll effect). */
export const attendanceExceptionSchema = z.strictObject({
  id: z.uuid(),
  employee: z.strictObject({
    id: z.uuid(),
    display_name: z.string(),
    employee_code: z.string().nullable().optional(),
  }),
  branch_id: z.uuid(),
  business_date: wireDate,
  exception_type: codeOf(AttendanceExceptionType),
  minutes: z.int().nullable(),
  shift: shiftRef.nullable(),
  attendance_record_id: z.uuid().nullable(),
  detected_at: wireDateTime,
  status: codeOf(AttendanceExceptionStatus),
  leave_id: z.uuid().nullable(),
  resolution_reason: z.string().nullable(),
  resolved_by: userRefSchema.nullable(),
  resolved_at: wireDateTime.nullable(),
  payroll_effect: payrollEffect,
  locked: z.boolean(),
  changed_after_resolution: z.boolean(),
  updated_at: wireDateTime,
});

/** P5.ATT.04 answer: the caller's records and exceptions of the dates asked. */
export const myAttendanceSchema = z.strictObject({
  items: z.array(attendanceRecordSchema),
  exceptions: z.array(attendanceExceptionSchema),
});

export type AttendanceRecord = z.infer<typeof attendanceRecordSchema>;
export type AttendanceException = z.infer<typeof attendanceExceptionSchema>;
export type MyAttendance = z.infer<typeof myAttendanceSchema>;
export type AttendanceStatus = z.infer<typeof attendanceStatusSchema>;
export type AttendanceQr = z.infer<typeof attendanceQrSchema>;
