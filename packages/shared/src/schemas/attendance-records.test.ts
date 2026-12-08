import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import {
  attendanceEvidenceQuerySchema,
  attendanceEvidenceSchema,
  attendanceExceptionPageSchema,
  attendanceExceptionsQuerySchema,
  attendanceRecordListItemSchema,
  attendanceRecordPageSchema,
  attendanceRecordsQuerySchema,
  attendanceSummaryQuerySchema,
  attendanceSummarySchema,
  attendanceTodayQuerySchema,
  attendanceTodaySchema,
  correctionSchema,
  manualAttendanceSchema,
  manualClockOutSchema,
  resolveSchema,
  voidSchema,
} from './attendance.js';
import { CATALOGUE_CODE_PREFIX } from './catalogue-code.js';

// add-attendance-records task 1.5 — the request schemas of P5.ATR.03 – 09 and P5.EXC.01 – 02 and the response
// schemas of the reads (API-ERR-03 · CG-API-08 · readings 4 and 5 · AR8 ★). Fixture values: Ko Min and Ko Aung
// at B3 (spec-fixtures §2).
const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
const KO_AUNG = '0199a3f2-0000-7000-8003-00000000e004';
const KO_MIN = '0199a3f2-0000-7000-8003-00000000e005';
const LEAVE = '0199a3f2-0000-7000-8009-000000000001';
const PAID = '0199a3f2-0000-7000-8010-000000000001';
const IN = '2026-10-05T10:05:00+06:30';

/** The `errors[]` the API answers for a schema failure: the catalogue code or the Zod issue name. */
function fieldErrorsOf(schema: z.ZodType, value: unknown): { field: string; code: string }[] {
  const result = schema.safeParse(value);
  if (result.success) return [];
  return result.error.issues.map((issue) => ({
    field: issue.path.map(String).join('.'),
    code: issue.message.startsWith(CATALOGUE_CODE_PREFIX)
      ? issue.message.slice(CATALOGUE_CODE_PREFIX.length)
      : issue.code,
  }));
}

const manual = { employee_id: KO_MIN, branch_id: B3, clock_in_at: IN, manual_reason: 1 };

describe('add-attendance-records · attendance · manualAttendanceSchema (P5.ATR.03)', () => {
  it('Scenario: His phone is broken — the body of the spec passes, no clock-out', () => {
    expect(fieldErrorsOf(manualAttendanceSchema, manual)).toStrictEqual([]);
    expect(manualAttendanceSchema.parse(manual).clock_out_at).toBeUndefined();
  });

  it('Scenario: Other needs a note — a missing, null or blank note is reason_required on manual_note', () => {
    for (const note of [undefined, null, '', '   ']) {
      expect(
        fieldErrorsOf(manualAttendanceSchema, { ...manual, manual_reason: 9, manual_note: note }),
      ).toStrictEqual([{ field: 'manual_note', code: 'reason_required' }]);
    }
  });

  it('a note of 1,000 characters passes, 1,001 is too_big (reading 4)', () => {
    const body = { ...manual, manual_reason: 9 };
    expect(
      fieldErrorsOf(manualAttendanceSchema, { ...body, manual_note: 'a'.repeat(1000) }),
    ).toStrictEqual([]);
    expect(
      fieldErrorsOf(manualAttendanceSchema, { ...body, manual_note: 'a'.repeat(1001) }),
    ).toStrictEqual([{ field: 'manual_note', code: 'too_big' }]);
  });

  it('a phone-unavailable entry needs no note, and a blank one is stored as none', () => {
    expect(manualAttendanceSchema.parse({ ...manual, manual_note: '  ' }).manual_note).toBeNull();
  });

  it('only 1 and 9 are reasons; the clock-out may be null; a time without an offset is refused', () => {
    expect(fieldErrorsOf(manualAttendanceSchema, { ...manual, manual_reason: 2 })).toStrictEqual([
      { field: 'manual_reason', code: 'invalid_value' },
    ]);
    expect(fieldErrorsOf(manualAttendanceSchema, { ...manual, clock_out_at: null })).toStrictEqual(
      [],
    );
    expect(
      fieldErrorsOf(manualAttendanceSchema, { ...manual, clock_in_at: '2026-10-05T10:05:00' }),
    ).toStrictEqual([{ field: 'clock_in_at', code: 'invalid_format' }]);
  });

  it('the employee and the branch are required ids', () => {
    expect(
      fieldErrorsOf(manualAttendanceSchema, { clock_in_at: IN, manual_reason: 1 }),
    ).toStrictEqual([
      { field: 'employee_id', code: 'invalid_type' },
      { field: 'branch_id', code: 'invalid_type' },
    ]);
  });
});

describe('add-attendance-records · attendance · manualClockOutSchema (P5.ATR.04)', () => {
  const body = { clock_out_at: '2026-10-05T20:00:00+06:30', reason: 'Left at 8:00 PM' };

  it('Scenario: Ko Min left without clocking out — the body passes, the reason is trimmed', () => {
    expect(manualClockOutSchema.parse({ ...body, reason: '  Left at 8:00 PM ' }).reason).toBe(
      'Left at 8:00 PM',
    );
  });

  it('Scenario: No reason — a blank, a missing and an empty reason are reason_required', () => {
    for (const reason of [' ', '', undefined, null]) {
      expect(fieldErrorsOf(manualClockOutSchema, { ...body, reason })).toStrictEqual([
        { field: 'reason', code: 'reason_required' },
      ]);
    }
  });

  it('a reason of 1,000 characters passes, 1,001 is too_big', () => {
    expect(
      fieldErrorsOf(manualClockOutSchema, { ...body, reason: 'a'.repeat(1000) }),
    ).toStrictEqual([]);
    expect(
      fieldErrorsOf(manualClockOutSchema, { ...body, reason: 'a'.repeat(1001) }),
    ).toStrictEqual([{ field: 'reason', code: 'too_big' }]);
  });

  it('the time is required', () => {
    expect(fieldErrorsOf(manualClockOutSchema, { reason: 'x' })).toStrictEqual([
      { field: 'clock_out_at', code: 'invalid_type' },
    ]);
  });
});

describe('add-attendance-records · attendance · correctionSchema (P5.ATR.05)', () => {
  const body = {
    clock_in_at: '2026-10-03T09:20:00+06:30',
    correction_reason: 'Arrived 9:20 per the shop log',
    expected_updated_at: '2026-10-05T09:00:00.123+06:30',
  };

  it('Scenario: A late start corrected — passes; each time is optional', () => {
    expect(fieldErrorsOf(correctionSchema, body)).toStrictEqual([]);
    expect(
      fieldErrorsOf(correctionSchema, { ...body, clock_in_at: undefined, clock_out_at: IN }),
    ).toStrictEqual([]);
  });

  it('a blank reason is reason_required; expected_updated_at is required', () => {
    expect(fieldErrorsOf(correctionSchema, { ...body, correction_reason: '  ' })).toStrictEqual([
      { field: 'correction_reason', code: 'reason_required' },
    ]);
    expect(
      fieldErrorsOf(correctionSchema, { ...body, expected_updated_at: undefined }),
    ).toStrictEqual([{ field: 'expected_updated_at', code: 'invalid_type' }]);
  });

  it('the employee and the branch cannot be sent: they are stripped (times only)', () => {
    const parsed = correctionSchema.parse({ ...body, employee_id: KO_AUNG, branch_id: B3 });
    expect(Object.keys(parsed).sort()).toStrictEqual([
      'clock_in_at',
      'correction_reason',
      'expected_updated_at',
    ]);
  });
});

describe('add-attendance-records · attendance · voidSchema (P5.ATR.06)', () => {
  it('Scenario: Entered for the wrong barber — passes; blank or missing is reason_required', () => {
    expect(fieldErrorsOf(voidSchema, { void_reason: 'Wrong person — was Ko Aung' })).toStrictEqual(
      [],
    );
    for (const value of [{ void_reason: ' ' }, {}]) {
      expect(fieldErrorsOf(voidSchema, value)).toStrictEqual([
        { field: 'void_reason', code: 'reason_required' },
      ]);
    }
  });
});

describe('add-attendance-records · attendance · resolveSchema (P5.EXC.02)', () => {
  it('Scenario: Excused — needs a reason, "Bus broke down" passes; none, null or blank is reason_required', () => {
    expect(fieldErrorsOf(resolveSchema, { status: 2, reason: 'Bus broke down' })).toStrictEqual([]);
    for (const reason of [undefined, null, '', ' ']) {
      expect(fieldErrorsOf(resolveSchema, { status: 2, reason })).toStrictEqual([
        { field: 'reason', code: 'reason_required' },
      ]);
    }
  });

  it('Scenario: Void needs a reason too; Confirmed and the undo need none', () => {
    expect(fieldErrorsOf(resolveSchema, { status: 0 })).toStrictEqual([
      { field: 'reason', code: 'reason_required' },
    ]);
    expect(fieldErrorsOf(resolveSchema, { status: 3 })).toStrictEqual([]);
    expect(fieldErrorsOf(resolveSchema, { status: 1 })).toStrictEqual([]);
  });

  it('a reason of 1,000 characters passes, 1,001 is too_big; the status is 0 – 4', () => {
    expect(fieldErrorsOf(resolveSchema, { status: 3, reason: 'a'.repeat(1000) })).toStrictEqual([]);
    expect(fieldErrorsOf(resolveSchema, { status: 3, reason: 'a'.repeat(1001) })).toStrictEqual([
      { field: 'reason', code: 'too_big' },
    ]);
    expect(fieldErrorsOf(resolveSchema, { status: 5 })).toStrictEqual([
      { field: 'status', code: 'invalid_value' },
    ]);
  });

  it('leave_id and create_leave are refused for every status but 4', () => {
    for (const status of [0, 1, 2, 3]) {
      const base = status === 0 || status === 2 ? { status, reason: 'Bus broke down' } : { status };
      expect(fieldErrorsOf(resolveSchema, { ...base, leave_id: LEAVE })).toStrictEqual([
        { field: 'leave_id', code: 'custom' },
      ]);
      expect(
        fieldErrorsOf(resolveSchema, {
          ...base,
          create_leave: { leave_type_id: PAID, day_portion: 1 },
        }),
      ).toStrictEqual([{ field: 'create_leave', code: 'custom' }]);
    }
  });

  it('Scenario: A leave — leave_id xor create_leave for status 4', () => {
    expect(fieldErrorsOf(resolveSchema, { status: 4, leave_id: LEAVE })).toStrictEqual([]);
    expect(
      fieldErrorsOf(resolveSchema, {
        status: 4,
        create_leave: { leave_type_id: PAID, day_portion: 1 },
      }),
    ).toStrictEqual([]);
    expect(fieldErrorsOf(resolveSchema, { status: 4 })).toStrictEqual([
      { field: 'leave_id', code: 'custom' },
    ]);
    expect(
      fieldErrorsOf(resolveSchema, {
        status: 4,
        leave_id: LEAVE,
        create_leave: { leave_type_id: PAID, day_portion: 1 },
      }),
    ).toStrictEqual([{ field: 'leave_id', code: 'custom' }]);
    expect(
      fieldErrorsOf(resolveSchema, { status: 4, leave_id: null, create_leave: null }),
    ).toStrictEqual([{ field: 'leave_id', code: 'custom' }]);
  });

  it('create_leave: the portion is 1 – 3 and the type an id', () => {
    expect(
      fieldErrorsOf(resolveSchema, {
        status: 4,
        create_leave: { leave_type_id: PAID, day_portion: 4 },
      }),
    ).toStrictEqual([{ field: 'create_leave.day_portion', code: 'invalid_value' }]);
  });
});

describe('add-attendance-records · attendance · attendanceRecordsQuerySchema (P5.ATR.01)', () => {
  it('no member is required; limit defaults to 25 and include_voided to false', () => {
    const parsed = attendanceRecordsQuerySchema.parse({});
    expect(parsed.limit).toBe(25);
    expect(parsed.include_voided).toBe(false);
    expect(parsed.from).toBeUndefined();
    expect(parsed.to).toBeUndefined();
  });

  it('Scenario: to before from → end_before_start on to (AR8 ★); the same day passes', () => {
    expect(
      fieldErrorsOf(attendanceRecordsQuerySchema, { from: '2026-10-05', to: '2026-10-04' }),
    ).toStrictEqual([{ field: 'to', code: 'end_before_start' }]);
    expect(
      fieldErrorsOf(attendanceRecordsQuerySchema, { from: '2026-10-05', to: '2026-10-05' }),
    ).toStrictEqual([]);
  });

  it('limit 1 and 100 pass; 0 and 101 are refused', () => {
    for (const [limit, ok] of [
      ['1', true],
      ['100', true],
      ['0', false],
      ['101', false],
    ] as const) {
      expect(attendanceRecordsQuerySchema.safeParse({ limit }).success).toBe(ok);
    }
  });

  it('method is 1 or 2, open and include_voided are true / false', () => {
    const parsed = attendanceRecordsQuerySchema.parse({
      method: '2',
      open: 'true',
      include_voided: 'true',
    });
    expect([parsed.method, parsed.open, parsed.include_voided]).toStrictEqual([2, true, true]);
    expect(attendanceRecordsQuerySchema.parse({ open: 'false' }).open).toBe(false);
    for (const bad of [{ method: '3' }, { method: '' }, { open: 'yes' }]) {
      expect(attendanceRecordsQuerySchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe('add-attendance-records · attendance · attendanceExceptionsQuerySchema (P5.EXC.01)', () => {
  it('Scenario: A September exception — type and status repeat, as a number each', () => {
    const parsed = attendanceExceptionsQuerySchema.parse({
      status: ['1', '3'],
      type: '3',
      from: '2026-09-01',
      to: '2026-09-30',
    });
    expect(parsed.status).toStrictEqual([1, 3]);
    expect(parsed.type).toStrictEqual([3]);
  });

  it('no status is no filter here (the read answers OPEN); ?status= is a 400 and never VOID', () => {
    expect(attendanceExceptionsQuerySchema.parse({}).status).toBeUndefined();
    expect(attendanceExceptionsQuerySchema.safeParse({ status: '' }).success).toBe(false);
    expect(attendanceExceptionsQuerySchema.parse({ status: '0' }).status).toStrictEqual([0]);
  });

  it('a status above 4 and a type above 4 are refused; to before from is end_before_start on to', () => {
    expect(attendanceExceptionsQuerySchema.safeParse({ status: '5' }).success).toBe(false);
    expect(attendanceExceptionsQuerySchema.safeParse({ type: '5' }).success).toBe(false);
    expect(
      fieldErrorsOf(attendanceExceptionsQuerySchema, { from: '2026-10-05', to: '2026-10-01' }),
    ).toStrictEqual([{ field: 'to', code: 'end_before_start' }]);
  });
});

describe('add-attendance-records · attendance · the other queries', () => {
  it('evidence: employee_id and date are required', () => {
    expect(fieldErrorsOf(attendanceEvidenceQuerySchema, { date: '2026-10-05' })).toStrictEqual([
      { field: 'employee_id', code: 'invalid_type' },
    ]);
    expect(
      fieldErrorsOf(attendanceEvidenceQuerySchema, { employee_id: KO_AUNG, date: '2026-13-01' }),
    ).toStrictEqual([{ field: 'date', code: 'invalid_format' }]);
  });

  it('summary: month is YYYY-MM — 2026-10 passes, 2026-13, 2026-1 and 2026-10-05 are refused', () => {
    expect(attendanceSummaryQuerySchema.safeParse({ month: '2026-10' }).success).toBe(true);
    for (const month of ['2026-13', '2026-1', '2026-10-05', '2026-00']) {
      expect(attendanceSummaryQuerySchema.safeParse({ month }).success).toBe(false);
    }
    expect(attendanceSummaryQuerySchema.safeParse({}).success).toBe(true);
  });

  it('today: the branch is required', () => {
    expect(fieldErrorsOf(attendanceTodayQuerySchema, {})).toStrictEqual([
      { field: 'branch_id', code: 'invalid_type' },
    ]);
    expect(attendanceTodayQuerySchema.safeParse({ branch_id: B3 }).success).toBe(true);
  });
});

describe('add-attendance-records · attendance · the response schemas', () => {
  const employee = { id: KO_MIN, display_name: 'Ko Min' };
  const item = {
    id: LEAVE,
    employee,
    branch_id: B3,
    business_date: '2026-10-05',
    clock_in_at: IN,
    clock_out_at: null,
    method: 2,
    clock_out_source: null,
    late_minutes: 5,
    early_leave_minutes: 0,
    worked_minutes: null,
    clock_in_distance_meters: 44,
    corrected: false,
    voided: false,
  };

  it("Scenario: Ma Hnin's today — a list item with the distance and no coordinate member", () => {
    expect(attendanceRecordListItemSchema.safeParse(item).success).toBe(true);
    for (const member of ['clock_in_latitude', 'clock_in_longitude', 'clock_out_latitude']) {
      expect(
        attendanceRecordListItemSchema.safeParse({ ...item, [member]: 16.8004 }).success,
        member,
      ).toBe(false);
    }
    expect(
      Object.keys(attendanceRecordListItemSchema.shape).filter((k) => /lati|long/.test(k)),
    ).toStrictEqual([]);
  });

  it('the page carries next_cursor; the records and the exceptions pages refuse an unknown member', () => {
    expect(
      attendanceRecordPageSchema.safeParse({ items: [item], next_cursor: null, total: null })
        .success,
    ).toBe(true);
    expect(
      attendanceRecordPageSchema.safeParse({ items: [], next_cursor: null, x: 1 }).success,
    ).toBe(false);
    expect(attendanceExceptionPageSchema.safeParse({ items: [], next_cursor: 'abc' }).success).toBe(
      true,
    );
  });

  it('AttendanceEvidence: a performer visit, the shift and the record', () => {
    const evidence = {
      employee: { id: KO_AUNG, display_name: 'Ko Aung', employee_code: 'E004' },
      date: '2026-10-05',
      visits: [
        {
          visit_id: LEAVE,
          branch_id: B3,
          status: 3,
          started_at: '2026-10-05T10:05:00+06:30',
          completed_at: '2026-10-05T10:40:00+06:30',
          finished_at: '2026-10-05T10:42:00+06:30',
          role: 'performer',
        },
      ],
      shifts: [
        {
          id: PAID,
          branch_id: B3,
          starts_at: '2026-10-05T09:00:00+06:30',
          ends_at: '2026-10-05T21:00:00+06:30',
        },
      ],
      records: [item],
    };
    expect(attendanceEvidenceSchema.safeParse(evidence).success).toBe(true);
    expect(
      attendanceEvidenceSchema.safeParse({
        ...evidence,
        visits: [{ ...evidence.visits[0], role: 'owner' }],
      }).success,
    ).toBe(false);
  });

  it("AttendanceSummaryItem: Ko Min's October and the half day of U Kyaw Zin", () => {
    const summary = {
      month: '2026-10',
      items: [
        {
          employee,
          scheduled_days: 4,
          present_days: 2,
          worked_minutes: 600,
          late_count: 1,
          late_minutes: 5,
          early_leave_count: 0,
          absent_days: 1,
          incomplete_count: 1,
          manual_count: 1,
          exceptions_by_status: { open: 3, excused: 1, confirmed: 0, leave: 0, void: 0 },
        },
        {
          employee: { id: KO_AUNG, display_name: 'U Kyaw Zin' },
          scheduled_days: 1,
          present_days: 1,
          worked_minutes: 240,
          late_count: 0,
          late_minutes: 0,
          early_leave_count: 0,
          absent_days: 0.5,
          incomplete_count: 0,
          manual_count: 0,
          exceptions_by_status: { open: 1, excused: 0, confirmed: 0, leave: 0, void: 0 },
        },
      ],
    };
    expect(attendanceSummarySchema.safeParse(summary).success).toBe(true);
    expect(attendanceSummarySchema.safeParse({ ...summary, month: '2026-13' }).success).toBe(false);
  });

  it('TodayAttendanceItem: the seven states, and only those', () => {
    const today = (state: string) => ({
      date: '2026-10-05',
      items: [
        {
          employee,
          state,
          blocks: [{ starts_at: IN, ends_at: '2026-10-05T20:00:00+06:30' }],
          record: null,
          open_exceptions: [{ id: LEAVE, exception_type: 1, status: 1, minutes: 12 }],
        },
      ],
    });
    for (const state of [
      'on_leave',
      'clocked_in',
      'unscheduled_in',
      'clocked_out',
      'absent',
      'late',
      'not_yet',
    ]) {
      expect(attendanceTodaySchema.safeParse(today(state)).success, state).toBe(true);
    }
    expect(attendanceTodaySchema.safeParse(today('away')).success).toBe(false);
  });
});
