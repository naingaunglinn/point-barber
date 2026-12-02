// The attendance schemas of add-attendance-clock as OpenAPI Part 5 writes them — copied on 30/Nov/2026
// from point-sdd docs/api/openapi/part5-commission-payroll-attendance.yaml (components.schemas
// `AttendanceRecord`, `AttendanceStatus`, `AttendanceQr`, `ClockInRequest`, `ClockOutRequest`; `Warning`
// and `ExceptionBrief` are written out where they are referenced). CI does not check out point-sdd, so
// the copy lives here, as for Part 2 – 4 (part2-4-contract.ts) and the receivables
// (part5-receivables-contract.ts). Only the members, types, formats, enums and required lists are kept.

const uuid = { type: 'string', format: 'uuid' };
const date = { type: 'string', format: 'date' };
const dateTime = { type: 'string', format: 'date-time' };
const nullable = (schema: Record<string, unknown>) => ({
  ...schema,
  type: [schema.type, 'null'],
});
const integer = { type: 'integer' };
const userRef = {
  type: 'object',
  required: ['user_id', 'display_name'],
  properties: { user_id: uuid, display_name: { type: 'string' } },
};
const shiftRef = {
  type: 'object',
  required: ['id', 'starts_at', 'ends_at'],
  properties: { id: uuid, starts_at: dateTime, ends_at: dateTime },
};
const exceptionBrief = {
  type: 'object',
  required: ['id', 'exception_type', 'status'],
  properties: {
    id: uuid,
    exception_type: { type: 'integer', enum: [1, 2, 3, 4] },
    status: { type: 'integer', enum: [0, 1, 2, 3, 4] },
    minutes: nullable(integer),
  },
};
// The one shared `Warning` (owner 26/Nov/2026): Part 5's copy gains Part 1's optional `items`.
const warning = {
  type: 'object',
  required: ['code'],
  properties: { code: { type: 'string' }, params: { type: 'object' }, items: { type: 'array' } },
};
const position = {
  latitude: { type: 'number' },
  longitude: { type: 'number' },
  accuracy_meters: { type: 'number' },
};

const attendanceRecord = {
  type: 'object',
  required: [
    'id',
    'employee',
    'branch_id',
    'business_date',
    'clock_in_at',
    'clock_out_at',
    'method',
    'clock_out_source',
    'late_minutes',
    'early_leave_minutes',
    'exceptions',
    'created_at',
    'updated_at',
  ],
  properties: {
    id: uuid,
    employee: {
      type: 'object',
      required: ['id', 'display_name'],
      properties: {
        id: uuid,
        display_name: { type: 'string' },
        employee_code: nullable({ type: 'string' }),
      },
    },
    branch_id: uuid,
    business_date: date,
    clock_in_at: dateTime,
    clock_out_at: nullable(dateTime),
    method: { type: 'integer', enum: [1, 2] },
    clock_out_source: { type: ['integer', 'null'], enum: [1, 2, 3] },
    shift: { oneOf: [shiftRef, { type: 'null' }] },
    late_minutes: integer,
    early_leave_minutes: integer,
    worked_minutes: nullable(integer),
    clock_in_distance_meters: nullable(integer),
    clock_out_distance_meters: nullable(integer),
    clock_in_latitude: nullable({ type: 'number' }),
    clock_in_longitude: nullable({ type: 'number' }),
    clock_out_latitude: nullable({ type: 'number' }),
    clock_out_longitude: nullable({ type: 'number' }),
    device_label: nullable({ type: 'string' }),
    manual_reason: { type: ['integer', 'null'], enum: [1, 9] },
    manual_note: nullable({ type: 'string' }),
    entered_by: { oneOf: [userRef, { type: 'null' }] },
    corrected_at: nullable(dateTime),
    corrected_by: { oneOf: [userRef, { type: 'null' }] },
    correction_reason: nullable({ type: 'string' }),
    voided_at: nullable(dateTime),
    voided_by: { oneOf: [userRef, { type: 'null' }] },
    void_reason: nullable({ type: 'string' }),
    exceptions: { type: 'array', items: exceptionBrief },
    warnings: { type: 'array', items: warning },
    created_at: dateTime,
    updated_at: dateTime,
  },
};

export const ATTENDANCE_SCHEMAS: Record<string, Record<string, unknown>> = {
  AttendanceRecord: attendanceRecord,
  AttendanceStatus: {
    type: 'object',
    required: ['mode', 'open_record', 'today_blocks', 'branches'],
    properties: {
      mode: {
        type: 'object',
        required: ['qr_required', 'gps_required', 'manual_only', 'max_gps_accuracy_meters'],
        properties: {
          qr_required: { type: 'boolean' },
          gps_required: { type: 'boolean' },
          manual_only: { type: 'boolean' },
          max_gps_accuracy_meters: integer,
        },
      },
      open_record: { oneOf: [attendanceRecord, { type: 'null' }] },
      today_blocks: {
        type: 'array',
        items: {
          type: 'object',
          required: ['branch_id', 'starts_at', 'ends_at', 'shift_ids'],
          properties: {
            branch_id: uuid,
            starts_at: dateTime,
            ends_at: dateTime,
            shift_ids: { type: 'array', items: uuid },
          },
        },
      },
      branches: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'name_mm', 'radius_meters', 'has_location'],
          properties: {
            id: uuid,
            name_mm: { type: 'string' },
            name_en: nullable({ type: 'string' }),
            radius_meters: integer,
            has_location: { type: 'boolean' },
          },
        },
      },
    },
  },
  AttendanceQr: {
    type: 'object',
    required: ['branch_id', 'active', 'history'],
    properties: {
      branch_id: uuid,
      active: {
        oneOf: [
          {
            type: 'object',
            required: ['id', 'token', 'qr_payload', 'created_at', 'created_by'],
            properties: {
              id: uuid,
              token: { type: 'string' },
              qr_payload: { type: 'string' },
              created_at: dateTime,
              created_by: userRef,
            },
          },
          { type: 'null' },
        ],
      },
      history: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'created_at', 'created_by'],
          properties: {
            id: uuid,
            created_at: dateTime,
            created_by: userRef,
            revoked_at: nullable(dateTime),
            revoked_by: { oneOf: [userRef, { type: 'null' }] },
          },
        },
      },
    },
  },
  AttendanceException: {
    type: 'object',
    required: [
      'id',
      'employee',
      'branch_id',
      'business_date',
      'exception_type',
      'detected_at',
      'status',
      'payroll_effect',
      'locked',
      'updated_at',
    ],
    properties: {
      id: uuid,
      employee: {
        type: 'object',
        required: ['id', 'display_name'],
        properties: {
          id: uuid,
          display_name: { type: 'string' },
          employee_code: nullable({ type: 'string' }),
        },
      },
      branch_id: uuid,
      business_date: date,
      exception_type: { type: 'integer', enum: [1, 2, 3, 4] },
      minutes: nullable(integer),
      shift: { oneOf: [shiftRef, { type: 'null' }] },
      attendance_record_id: nullable(uuid),
      detected_at: dateTime,
      status: { type: 'integer', enum: [0, 1, 2, 3, 4] },
      leave_id: nullable(uuid),
      resolution_reason: nullable({ type: 'string' }),
      resolved_by: { oneOf: [userRef, { type: 'null' }] },
      resolved_at: nullable(dateTime),
      payroll_effect: { type: 'string', enum: ['deducted', 'not_deducted', 'not_deductible'] },
      locked: { type: 'boolean' },
      changed_after_resolution: { type: 'boolean' },
      updated_at: dateTime,
    },
  },
  ClockInRequest: {
    type: 'object',
    required: ['qr_token', 'latitude', 'longitude', 'accuracy_meters'],
    properties: { qr_token: { type: 'string' }, ...position },
  },
  ClockOutRequest: {
    type: 'object',
    required: ['latitude', 'longitude', 'accuracy_meters'],
    properties: position,
  },
};

/**
 * The seven operations of P5.ATT.01 – 04 and P5.QR.01 – 03 (OpenAPI Part 5): `<method> <path>` →
 * operationId. The three QR paths come with their controller (A2); the four own-clock paths with A3
 * and A4.
 */
export const ATTENDANCE_OPERATIONS: Record<string, string> = {
  'get /me/attendance/status': 'myAttendanceStatus',
  'post /me/attendance/clock-in': 'clockIn',
  'post /me/attendance/clock-out': 'clockOut',
  'get /me/attendance': 'myAttendance',
  'get /branches/{id}/attendance-qr': 'attendanceQrGet',
  'post /branches/{id}/attendance-qr': 'attendanceQrIssue',
  'post /branches/{id}/attendance-qr/revoke': 'attendanceQrRevoke',
};
