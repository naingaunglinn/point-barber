import { z } from 'zod';

import { ErrorCode } from '../constants/error-codes.js';
import {
  AttendanceExceptionStatus,
  AttendanceExceptionType,
  AttendanceMethod,
  ClockOutSource,
  DayPortion,
  ManualReason,
} from '../constants/status.js';

import { CATALOGUE_CODE_PREFIX, catalogueCode } from './catalogue-code.js';
import { listQuerySchema } from './list-query.js';
import { warningSchema } from './sales.js';
import { codeOf, repeated, userRefSchema, wireDate, wireDateTime } from './wire.js';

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

// ———— add-attendance-records — P5.ATR.01 – 09 and P5.EXC.01 – 02 (API Part 5 §10 / §11 · OpenAPI Part 5) ————
// Request objects are plain z.object: an unknown member is stripped (CG-API-03). A blank or missing reason
// carries the catalogue code `reason_required` on its member; the write's body pipe answers it as the
// problem `reason_required` (reading 5), every other failure as `validation`.

/** The longest reason or note of a manager's write (OpenAPI `maxLength`). */
export const ATTENDANCE_REASON_MAX = 1000;
/** The employees of one month / day read: at most this many a query (design D8 · CG-PERF-02). */
export const ATTENDANCE_READ_MAX = 100;

const REASON_REQUIRED = catalogueCode(ErrorCode.REASON_REQUIRED);
/** A missing or non-text reason is `reason_required` too; the length bound keeps its own `too_big`. */
const reasonType = {
  error: (issue: { code: string }) =>
    issue.code === 'invalid_type' ? REASON_REQUIRED.error : undefined,
};

/** A required reason: trimmed, 1 – 1,000 characters; missing or blank → `reason_required` (reading 5). */
const requiredReason = z
  .string(reasonType)
  .trim()
  .min(1, REASON_REQUIRED)
  .max(ATTENDANCE_REASON_MAX);

/** Blank after trimming → null (a blank note is no note). */
const blankAsNull = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? null : value;

const monthOf = z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/);

/** `YYYY-MM-DD` texts sort as dates; a text that is no date has its own issue. */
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

const queryFlag = z.stringbool({ truthy: ['true'], falsy: ['false'] });
/** A numeric code of a named set in a query string: digits only, so `?status=` is a 400 and never status 0. */
const queryCode = <T extends Record<string, number>>(set: T) =>
  z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(set));

/** P5.ATR.03 body — OpenAPI `ManualAttendanceCreate`; OTHER needs a note (reading 4). */
export const manualAttendanceSchema = z
  .object({
    employee_id: z.uuid(),
    branch_id: z.uuid(),
    clock_in_at: wireDateTime,
    clock_out_at: wireDateTime.nullish(),
    manual_reason: codeOf(ManualReason),
    manual_note: z
      .preprocess(blankAsNull, z.string().max(ATTENDANCE_REASON_MAX).nullable())
      .optional(),
  })
  .check((ctx) => {
    const { manual_reason: reason, manual_note: note } = ctx.value;
    if (reason === ManualReason.OTHER && (note === undefined || note === null)) {
      ctx.issues.push({
        code: 'custom',
        message: `${CATALOGUE_CODE_PREFIX}${ErrorCode.REASON_REQUIRED}`,
        path: ['manual_note'],
        input: note,
      });
    }
  });

/** P5.ATR.04 body — OpenAPI `ManualClockOut`. */
export const manualClockOutSchema = z.object({
  clock_out_at: wireDateTime,
  reason: requiredReason,
});

/**
 * P5.ATR.05 body — OpenAPI `AttendanceCorrection`: the times only, a reason, and the `updated_at` the client
 * read (compared to the millisecond).
 */
export const correctionSchema = z.object({
  clock_in_at: wireDateTime.optional(),
  clock_out_at: wireDateTime.optional(),
  correction_reason: requiredReason,
  expected_updated_at: wireDateTime,
});

/** P5.ATR.06 body — OpenAPI `VoidRequest`. */
export const voidSchema = z.object({ void_reason: requiredReason });

/**
 * P5.EXC.02 body — OpenAPI `ExceptionResolveRequest`. EXCUSED (2) and VOID (0) need a reason; LEAVE (4) takes
 * exactly one of `leave_id` and `create_leave`; OPEN (1) is the undo.
 */
export const resolveSchema = z
  .object({
    status: codeOf(AttendanceExceptionStatus),
    reason: z.string().trim().max(ATTENDANCE_REASON_MAX).nullish(),
    leave_id: z.uuid().nullish(),
    create_leave: z.object({ leave_type_id: z.uuid(), day_portion: codeOf(DayPortion) }).nullish(),
  })
  .check((ctx) => {
    const { status, reason, leave_id: leaveId, create_leave: create } = ctx.value;
    const needsReason =
      status === AttendanceExceptionStatus.EXCUSED || status === AttendanceExceptionStatus.VOID;
    if (needsReason && (reason === undefined || reason === null || reason === '')) {
      ctx.issues.push({
        code: 'custom',
        message: `${CATALOGUE_CODE_PREFIX}${ErrorCode.REASON_REQUIRED}`,
        path: ['reason'],
        input: reason,
      });
    }
    // A leave is named only by LEAVE: any other status with `leave_id` or `create_leave` is refused, so no leave is
    // made for an exception that is not resolved as leave (400 `validation`, review of 08/Dec/2026).
    if (status !== AttendanceExceptionStatus.LEAVE) {
      if (leaveId !== undefined && leaveId !== null) {
        ctx.issues.push({
          code: 'custom',
          message: 'leave_id belongs to status 4 only',
          path: ['leave_id'],
          input: leaveId,
        });
      }
      if (create !== undefined && create !== null) {
        ctx.issues.push({
          code: 'custom',
          message: 'create_leave belongs to status 4 only',
          path: ['create_leave'],
          input: create,
        });
      }
    }
    if (status === AttendanceExceptionStatus.LEAVE) {
      const given =
        Number(leaveId !== undefined && leaveId !== null) +
        Number(create !== undefined && create !== null);
      if (given !== 1) {
        ctx.issues.push({
          code: 'custom',
          message: 'send exactly one of leave_id and create_leave',
          path: ['leave_id'],
          input: leaveId,
        });
      }
    }
  });

/**
 * P5.ATR.01 query — `from` defaults to today and `to` to `from` in the read (AR8 ★); `to` before `from` is
 * `end_before_start` on `to`. `include_voided` and `open` are the words `true` / `false`.
 */
export const attendanceRecordsQuerySchema = listQuerySchema
  .extend({
    branch_id: z.uuid().optional(),
    employee_id: z.uuid().optional(),
    from: wireDate.optional(),
    to: wireDate.optional(),
    method: queryCode(AttendanceMethod).optional(),
    open: queryFlag.optional(),
    include_voided: queryFlag.default(false),
  })
  .check(toBeforeFrom);

/** P5.ATR.07 query — both members required. */
export const attendanceEvidenceQuerySchema = z.object({ employee_id: z.uuid(), date: wireDate });

/** P5.ATR.08 query — `month` `YYYY-MM` (the read defaults to the current Myanmar month). */
export const attendanceSummaryQuerySchema = z.object({
  branch_id: z.uuid().optional(),
  month: monthOf.optional(),
  employee_id: z.uuid().optional(),
});

/** P5.ATR.09 query — the branch is required. */
export const attendanceTodayQuerySchema = z.object({ branch_id: z.uuid() });

/**
 * P5.EXC.01 query — `type` and `status` repeatable (the read defaults `status` to OPEN), `from` defaulting to
 * today in the read (OpenAPI); `to` before `from` is `end_before_start` on `to`.
 */
export const attendanceExceptionsQuerySchema = listQuerySchema
  .extend({
    branch_id: z.uuid().optional(),
    employee_id: z.uuid().optional(),
    from: wireDate.optional(),
    to: wireDate.optional(),
    type: repeated(queryCode(AttendanceExceptionType)).optional(),
    status: repeated(queryCode(AttendanceExceptionStatus)).optional(),
  })
  .check(toBeforeFrom);

// Responses (OpenAPI Part 5). The list item has no coordinate member at all (CG-SEC-07): the privacy of
// P5-RULE-13 is that the shape cannot carry one, not that a mask empties it.

const employeeCard = z.strictObject({
  id: z.uuid(),
  display_name: z.string(),
  employee_code: z.string().nullable().optional(),
});

/** `AttendanceRecordListItem` (P5.ATR.01 · evidence · today): the distance, never a coordinate. */
export const attendanceRecordListItemSchema = z.strictObject({
  id: z.uuid(),
  employee: employeeCard,
  branch_id: z.uuid(),
  business_date: wireDate,
  clock_in_at: wireDateTime,
  clock_out_at: wireDateTime.nullable().optional(),
  method: codeOf(AttendanceMethod),
  clock_out_source: codeOf(ClockOutSource).nullable().optional(),
  late_minutes: z.int(),
  early_leave_minutes: z.int().optional(),
  worked_minutes: z.int().nullable().optional(),
  clock_in_distance_meters: z.int().nullable().optional(),
  corrected: z.boolean(),
  voided: z.boolean(),
});

/** P5.ATR.01 answer — `{ items, next_cursor, total }` (API-DATA-08); `total` is null here. */
export const attendanceRecordPageSchema = z.strictObject({
  items: z.array(attendanceRecordListItemSchema),
  next_cursor: z.string().nullable(),
  total: z.int().nullable().optional(),
});

/** P5.EXC.01 answer. */
export const attendanceExceptionPageSchema = z.strictObject({
  items: z.array(attendanceExceptionSchema),
  next_cursor: z.string().nullable(),
  total: z.int().nullable().optional(),
});

/** `AttendanceEvidence` (P5.ATR.07): that day's visits, shifts and records of one employee. */
export const attendanceEvidenceSchema = z.strictObject({
  employee: employeeCard,
  date: wireDate,
  visits: z.array(
    z.strictObject({
      visit_id: z.uuid(),
      branch_id: z.uuid(),
      status: z.int(),
      started_at: wireDateTime,
      completed_at: wireDateTime.nullable().optional(),
      finished_at: wireDateTime.nullable().optional(),
      role: z.enum(['performer', 'recorder']),
    }),
  ),
  shifts: z.array(
    z.strictObject({
      id: z.uuid(),
      branch_id: z.uuid(),
      starts_at: wireDateTime,
      ends_at: wireDateTime,
    }),
  ),
  records: z.array(attendanceRecordListItemSchema),
});

/** `AttendanceSummaryItem` (P5.ATR.08 — AR3 ★): the month's counts of one employee. */
export const attendanceSummaryItemSchema = z.strictObject({
  employee: employeeCard,
  scheduled_days: z.number(),
  present_days: z.number(),
  worked_minutes: z.int(),
  late_count: z.int(),
  late_minutes: z.int(),
  early_leave_count: z.int(),
  absent_days: z.number(),
  incomplete_count: z.int(),
  manual_count: z.int(),
  exceptions_by_status: z.strictObject({
    open: z.int(),
    excused: z.int(),
    confirmed: z.int(),
    leave: z.int(),
    void: z.int(),
  }),
});

/** P5.ATR.08 answer. */
export const attendanceSummarySchema = z.strictObject({
  month: monthOf,
  items: z.array(attendanceSummaryItemSchema),
});

/** The seven "who is in" states (P5.ATR.09 — AR2 ★), in the order the first that holds is taken. */
export const TODAY_STATES = [
  'on_leave',
  'clocked_in',
  'unscheduled_in',
  'clocked_out',
  'absent',
  'late',
  'not_yet',
] as const;

/** `TodayAttendanceItem` (P5.ATR.09). */
export const todayAttendanceItemSchema = z.strictObject({
  employee: employeeCard,
  state: z.enum(TODAY_STATES),
  blocks: z.array(z.strictObject({ starts_at: wireDateTime, ends_at: wireDateTime })),
  record: attendanceRecordListItemSchema.nullable(),
  open_exceptions: z.array(exceptionBrief),
});

/** P5.ATR.09 answer. */
export const attendanceTodaySchema = z.strictObject({
  date: wireDate,
  items: z.array(todayAttendanceItemSchema),
});

export type ManualAttendanceBody = z.infer<typeof manualAttendanceSchema>;
export type ManualClockOutBody = z.infer<typeof manualClockOutSchema>;
export type CorrectionBody = z.infer<typeof correctionSchema>;
export type VoidBody = z.infer<typeof voidSchema>;
export type ResolveBody = z.infer<typeof resolveSchema>;
export type AttendanceRecordsQuery = z.infer<typeof attendanceRecordsQuerySchema>;
export type AttendanceEvidenceQuery = z.infer<typeof attendanceEvidenceQuerySchema>;
export type AttendanceSummaryQuery = z.infer<typeof attendanceSummaryQuerySchema>;
export type AttendanceTodayQuery = z.infer<typeof attendanceTodayQuerySchema>;
export type AttendanceExceptionsQuery = z.infer<typeof attendanceExceptionsQuerySchema>;
export type AttendanceRecordListItem = z.infer<typeof attendanceRecordListItemSchema>;
export type AttendanceRecordPage = z.infer<typeof attendanceRecordPageSchema>;
export type AttendanceExceptionPage = z.infer<typeof attendanceExceptionPageSchema>;
export type AttendanceEvidence = z.infer<typeof attendanceEvidenceSchema>;
export type AttendanceSummaryItem = z.infer<typeof attendanceSummaryItemSchema>;
export type AttendanceSummary = z.infer<typeof attendanceSummarySchema>;
export type TodayAttendanceItem = z.infer<typeof todayAttendanceItemSchema>;
export type AttendanceToday = z.infer<typeof attendanceTodaySchema>;
