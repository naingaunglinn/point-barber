import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import {
  attendanceQrRevokeSchema,
  attendanceQrSchema,
  attendanceRecordSchema,
  attendanceStatusSchema,
  clockInSchema,
  clockOutSchema,
  myAttendanceQuerySchema,
} from './attendance.js';
import { CATALOGUE_CODE_PREFIX } from './catalogue-code.js';

// add-attendance-clock task 1.5 — the request schemas of P5.ATT.02 / 03 / 04 and the response schemas
// (P5-RULE-13 · API-ERR-03 · CG-API-08). Fixture values: Ko Aung at B3 (spec-fixtures §2).
const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
const KO_AUNG = '0199a3f2-0000-7000-8003-00000000e004';
const KO_MIN = '0199a3f2-0000-7000-8003-00000000e005';
const TOKEN = 'A'.repeat(43);
const DOOR = { latitude: 16.8004, longitude: 96.15, accuracy_meters: 15 };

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

describe('add-attendance-clock · attendance · clockInSchema (P5.ATT.02)', () => {
  it('Scenario: qr_token 43 and 64 characters pass, 42 and 65 are refused on qr_token', () => {
    expect(fieldErrorsOf(clockInSchema, { qr_token: 'A'.repeat(43), ...DOOR })).toStrictEqual([]);
    expect(fieldErrorsOf(clockInSchema, { qr_token: 'A'.repeat(64), ...DOOR })).toStrictEqual([]);
    expect(fieldErrorsOf(clockInSchema, { qr_token: 'A'.repeat(42), ...DOOR })).toStrictEqual([
      { field: 'qr_token', code: 'too_small' },
    ]);
    expect(fieldErrorsOf(clockInSchema, { qr_token: 'A'.repeat(65), ...DOOR })).toStrictEqual([
      { field: 'qr_token', code: 'too_big' },
    ]);
  });

  it('latitude −90 … 90 and longitude −180 … 180 pass; one step beyond is refused', () => {
    for (const latitude of [-90, 0, 90]) {
      expect(fieldErrorsOf(clockInSchema, { qr_token: TOKEN, ...DOOR, latitude })).toStrictEqual(
        [],
      );
    }
    for (const longitude of [-180, 0, 180]) {
      expect(fieldErrorsOf(clockInSchema, { qr_token: TOKEN, ...DOOR, longitude })).toStrictEqual(
        [],
      );
    }
    expect(
      fieldErrorsOf(clockInSchema, { qr_token: TOKEN, ...DOOR, latitude: 90.1 }),
    ).toStrictEqual([{ field: 'latitude', code: 'too_big' }]);
    expect(
      fieldErrorsOf(clockInSchema, { qr_token: TOKEN, ...DOOR, longitude: -180.1 }),
    ).toStrictEqual([{ field: 'longitude', code: 'too_small' }]);
  });

  it('accuracy_meters 0 passes and a negative one is refused', () => {
    expect(
      fieldErrorsOf(clockInSchema, { qr_token: TOKEN, ...DOOR, accuracy_meters: 0 }),
    ).toStrictEqual([]);
    expect(
      fieldErrorsOf(clockInSchema, { qr_token: TOKEN, ...DOOR, accuracy_meters: -1 }),
    ).toStrictEqual([{ field: 'accuracy_meters', code: 'too_small' }]);
  });

  it('Scenario: a missing member is a 400 on that member (no position → latitude)', () => {
    expect(fieldErrorsOf(clockInSchema, { qr_token: TOKEN })).toStrictEqual([
      { field: 'latitude', code: 'invalid_type' },
      { field: 'longitude', code: 'invalid_type' },
      { field: 'accuracy_meters', code: 'invalid_type' },
    ]);
    expect(fieldErrorsOf(clockInSchema, DOOR)).toStrictEqual([
      { field: 'qr_token', code: 'invalid_type' },
    ]);
  });

  it('Scenario: nobody clocks in for a colleague — an extra employee_id is stripped', () => {
    expect(clockInSchema.parse({ qr_token: TOKEN, ...DOOR, employee_id: KO_MIN })).toStrictEqual({
      qr_token: TOKEN,
      ...DOOR,
    });
  });

  it('a position given as text is refused, not converted', () => {
    expect(
      fieldErrorsOf(clockInSchema, { qr_token: TOKEN, ...DOOR, latitude: '16.8004' }),
    ).toStrictEqual([{ field: 'latitude', code: 'invalid_type' }]);
  });
});

describe('add-attendance-clock · attendance · clockOutSchema (P5.ATT.03)', () => {
  it('needs the position and no token; the token and any extra member are stripped', () => {
    expect(clockOutSchema.parse({ ...DOOR, qr_token: TOKEN, employee_id: KO_AUNG })).toStrictEqual(
      DOOR,
    );
    expect(fieldErrorsOf(clockOutSchema, {})).toStrictEqual([
      { field: 'latitude', code: 'invalid_type' },
      { field: 'longitude', code: 'invalid_type' },
      { field: 'accuracy_meters', code: 'invalid_type' },
    ]);
  });

  it('keeps the bounds of the clock-in position', () => {
    expect(fieldErrorsOf(clockOutSchema, { ...DOOR, latitude: -91 })).toStrictEqual([
      { field: 'latitude', code: 'too_small' },
    ]);
  });
});

describe('add-attendance-clock · attendance · myAttendanceQuerySchema (P5.ATT.04)', () => {
  it('both dates are optional', () => {
    expect(myAttendanceQuerySchema.parse({})).toStrictEqual({});
    expect(myAttendanceQuerySchema.parse({ from: '2026-10-01' })).toStrictEqual({
      from: '2026-10-01',
    });
  });

  it('Scenario: to before from → end_before_start on to; one date passes', () => {
    expect(
      fieldErrorsOf(myAttendanceQuerySchema, { from: '2026-10-05', to: '2026-10-04' }),
    ).toStrictEqual([{ field: 'to', code: 'end_before_start' }]);
    expect(
      fieldErrorsOf(myAttendanceQuerySchema, { from: '2026-10-05', to: '2026-10-05' }),
    ).toStrictEqual([]);
  });

  it('Scenario: 05/Sep – 05/Oct (31 dates) passes, 04/Sep – 05/Oct (32) is too_big on to (AC5)', () => {
    expect(
      fieldErrorsOf(myAttendanceQuerySchema, { from: '2026-09-05', to: '2026-10-05' }),
    ).toStrictEqual([]);
    const result = myAttendanceQuerySchema.safeParse({ from: '2026-09-04', to: '2026-10-05' });
    expect(result.error?.issues).toMatchObject([{ code: 'too_big', maximum: 31, path: ['to'] }]);
  });

  it('a date that is not a calendar date is refused', () => {
    expect(fieldErrorsOf(myAttendanceQuerySchema, { from: '2026-02-30' })).toMatchObject([
      { field: 'from' },
    ]);
  });
});

describe('add-attendance-clock · attendance · attendanceQrRevokeSchema (P5.QR.03)', () => {
  it('the reason is optional, at most 1,000 characters', () => {
    expect(attendanceQrRevokeSchema.parse({})).toStrictEqual({});
    expect(attendanceQrRevokeSchema.parse({ reason: null })).toStrictEqual({ reason: null });
    expect(fieldErrorsOf(attendanceQrRevokeSchema, { reason: 'x'.repeat(1000) })).toStrictEqual([]);
    expect(fieldErrorsOf(attendanceQrRevokeSchema, { reason: 'x'.repeat(1001) })).toStrictEqual([
      { field: 'reason', code: 'too_big' },
    ]);
  });
});

describe('add-attendance-clock · attendance · the response schemas', () => {
  const user = { user_id: KO_AUNG, display_name: 'Ko Aung' };
  const record = {
    id: '0199a3f2-0000-7000-8005-000000000001',
    employee: { id: KO_AUNG, display_name: 'Ko Aung', employee_code: 'E004' },
    branch_id: B3,
    business_date: '2026-10-05',
    clock_in_at: '2026-10-05T08:55:00+06:30',
    clock_out_at: null,
    method: 1,
    clock_out_source: null,
    shift: null,
    late_minutes: 0,
    early_leave_minutes: 0,
    worked_minutes: null,
    clock_in_distance_meters: 44,
    clock_out_distance_meters: null,
    clock_in_latitude: 16.8004,
    clock_in_longitude: 96.15,
    device_label: 'Android · Chrome',
    manual_reason: null,
    manual_note: null,
    entered_by: null,
    corrected_at: null,
    corrected_by: null,
    correction_reason: null,
    voided_at: null,
    voided_by: null,
    void_reason: null,
    exceptions: [
      { id: '0199a3f2-0000-7000-8006-000000000001', exception_type: 1, status: 1, minutes: 12 },
    ],
    warnings: [{ code: 'late', params: { minutes: 12 } }],
    created_at: '2026-10-05T08:55:00+06:30',
    updated_at: '2026-10-05T08:55:00+06:30',
  };

  it('AttendanceRecord: an open record, the coordinates optional, an unknown member refused', () => {
    expect(attendanceRecordSchema.safeParse(record).success).toBe(true);
    const { clock_in_latitude: _la, clock_in_longitude: _lo, ...hidden } = record;
    expect(attendanceRecordSchema.safeParse(hidden).success).toBe(true);
    expect(attendanceRecordSchema.safeParse({ ...record, method: 3 }).success).toBe(false);
    expect(attendanceRecordSchema.safeParse({ ...record, token: TOKEN }).success).toBe(false);
  });

  it('AttendanceStatus: the mode, no open record, one block and one branch with its radius', () => {
    const status = {
      mode: {
        qr_required: true,
        gps_required: true,
        manual_only: false,
        max_gps_accuracy_meters: 100,
      },
      open_record: null,
      today_blocks: [
        {
          branch_id: B3,
          starts_at: '2026-10-05T09:00:00+06:30',
          ends_at: '2026-10-05T21:00:00+06:30',
          shift_ids: ['0199a3f2-0000-7000-8007-000000000001'],
        },
      ],
      branches: [
        {
          id: B3,
          name_mm: 'ပွိုင့် ၃.၀',
          name_en: 'Point 3.0',
          radius_meters: 100,
          has_location: true,
        },
      ],
    };
    expect(attendanceStatusSchema.safeParse(status).success).toBe(true);
    expect(attendanceStatusSchema.safeParse({ ...status, open_record: record }).success).toBe(true);
    expect(attendanceStatusSchema.safeParse({ ...status, branches: [{ id: B3 }] }).success).toBe(
      false,
    );
  });

  it('AttendanceQr: the history entries hold no token value', () => {
    const qr = {
      branch_id: B3,
      active: {
        id: '0199a3f2-0000-7000-8009-000000000001',
        token: TOKEN,
        qr_payload: `https://app.point.test/clock?t=${TOKEN}`,
        created_at: '2026-10-01T09:00:00+06:30',
        created_by: user,
      },
      history: [
        {
          id: '0199a3f2-0000-7000-8009-000000000001',
          created_at: '2026-10-01T09:00:00+06:30',
          created_by: user,
          revoked_at: null,
          revoked_by: null,
        },
      ],
    };
    expect(attendanceQrSchema.safeParse(qr).success).toBe(true);
    expect(attendanceQrSchema.safeParse({ ...qr, active: null }).success).toBe(true);
    const leaking = { ...qr, history: [{ ...qr.history[0], token: TOKEN }] };
    expect(attendanceQrSchema.safeParse(leaking).success).toBe(false);
  });
});
