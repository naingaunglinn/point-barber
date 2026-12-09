import {
  type AttendanceException,
  type AttendanceQr,
  type AttendanceRecord,
  type AttendanceStatus,
  type Grant,
  type MeResponse,
  AttendanceExceptionStatus,
  ScopeType,
  attendanceExceptionSchema,
  attendanceQrSchema,
  attendanceRecordSchema,
  attendanceStatusSchema,
} from '@point/shared';

import { IDS, meOf } from './pos-fixtures';
import { B1, BRANCHES } from './schedule-fixtures';

// add-attendance-clock — the clock screens' test data (spec-fixtures §9, Monday 05/Oct/2026): B3's token, Ko
// Aung's and Ko Min's records, the status and the Branch QR answers. Each answer is parsed with the strict
// response schema, so a test never feeds a screen a shape the API cannot answer.

/** B3's active token: 43 base64url characters, as the API issues it (P5-RULE-17). */
export const B3_TOKEN = 'abababababababababababababababababababababa';
export const B1_TOKEN = 'cdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdc';
/** What the poster of B3 encodes (APP_ORIGIN of the component tests is jsdom's). */
export const posterOf = (origin: string, token = B3_TOKEN) => `${origin}/clock?t=${token}`;

const AUNG = { id: IDS.AUNG, display_name: 'Ko Aung', employee_code: 'E004' };
export const RECORD_ID = '0199a3f2-0000-7000-800b-000000000001';

export function recordOf(overrides: Record<string, unknown> = {}): AttendanceRecord {
  return attendanceRecordSchema.parse({
    id: RECORD_ID,
    employee: AUNG,
    branch_id: IDS.B3,
    business_date: '2026-10-05',
    clock_in_at: '2026-10-05T09:02:00+06:30',
    clock_out_at: null,
    method: 1,
    clock_out_source: null,
    shift: null,
    late_minutes: 0,
    early_leave_minutes: 0,
    worked_minutes: null,
    clock_in_distance_meters: 44,
    clock_out_distance_meters: null,
    device_label: null,
    manual_reason: null,
    manual_note: null,
    entered_by: null,
    corrected_at: null,
    corrected_by: null,
    correction_reason: null,
    voided_at: null,
    voided_by: null,
    void_reason: null,
    exceptions: [],
    warnings: [],
    created_at: '2026-10-05T09:02:00+06:30',
    updated_at: '2026-10-05T09:02:00+06:30',
    ...overrides,
  });
}

export function statusOf(
  overrides: { open_record?: AttendanceRecord | null; manual_only?: boolean } = {},
): AttendanceStatus {
  const manualOnly = overrides.manual_only ?? false;
  return attendanceStatusSchema.parse({
    mode: {
      qr_required: !manualOnly,
      gps_required: true,
      manual_only: manualOnly,
      max_gps_accuracy_meters: 100,
    },
    open_record: overrides.open_record ?? null,
    today_blocks: [
      {
        branch_id: IDS.B3,
        starts_at: '2026-10-05T09:00:00+06:30',
        ends_at: '2026-10-05T21:00:00+06:30',
        shift_ids: ['0199a3f2-0000-7000-800c-000000000001'],
      },
    ],
    branches: [
      {
        id: IDS.B3,
        name_mm: 'ပွိုင့် ၃.၀',
        name_en: 'Point 3.0',
        radius_meters: 100,
        has_location: true,
      },
      {
        id: B1,
        name_mm: 'ပွိုင့် ၁.၀',
        name_en: 'Point 1.0',
        radius_meters: 100,
        has_location: true,
      },
    ],
  });
}

export function exceptionOf(overrides: Record<string, unknown> = {}): AttendanceException {
  return attendanceExceptionSchema.parse({
    id: '0199a3f2-0000-7000-800d-000000000001',
    employee: { id: '0199a3f2-0000-7000-8003-00000000e005', display_name: 'Ko Min' },
    branch_id: IDS.B3,
    business_date: '2026-10-05',
    exception_type: 1,
    minutes: 12,
    shift: null,
    attendance_record_id: null,
    detected_at: '2026-10-05T10:12:00+06:30',
    status: AttendanceExceptionStatus.OPEN,
    leave_id: null,
    resolution_reason: null,
    resolved_by: null,
    resolved_at: null,
    payroll_effect: 'deducted',
    locked: false,
    changed_after_resolution: false,
    updated_at: '2026-10-05T10:12:00+06:30',
    ...overrides,
  });
}

const issuer = { user_id: '0199a3f2-0000-7000-8002-00000000e001', display_name: 'U Kyaw Zin' };
const manager = { user_id: '0199a3f2-0000-7000-8002-00000000e002', display_name: 'Ma Hnin' };

/** B3 with its active code issued by U Kyaw Zin on 01/Oct/2026 9:00 AM. */
export function qrOf(overrides: { active?: boolean; revoked?: boolean } = {}): AttendanceQr {
  const active = overrides.active ?? true;
  return attendanceQrSchema.parse({
    branch_id: IDS.B3,
    active: active
      ? {
          id: '0199a3f2-0000-7000-800e-000000000002',
          token: B3_TOKEN,
          qr_payload: posterOf('https://app.point.test'),
          created_at: '2026-10-01T09:00:00+06:30',
          created_by: issuer,
        }
      : null,
    history: [
      ...(active
        ? [
            {
              id: '0199a3f2-0000-7000-800e-000000000002',
              created_at: '2026-10-01T09:00:00+06:30',
              created_by: issuer,
              revoked_at: null,
              revoked_by: null,
            },
          ]
        : []),
      ...(overrides.revoked === true
        ? [
            {
              id: '0199a3f2-0000-7000-800e-000000000001',
              created_at: '2026-09-01T09:00:00+06:30',
              created_by: issuer,
              revoked_at: '2026-10-05T09:30:00+06:30',
              revoked_by: manager,
            },
          ]
        : []),
    ],
  });
}

const grant = (code: string, branches: readonly string[] | null): Grant =>
  branches === null
    ? { code, scope_type: ScopeType.COMPANY, branch_ids: [] }
    : { code, scope_type: ScopeType.BRANCHES, branch_ids: [...branches] };

/** The people of the Branch QR spec: the Admin (all three, company scope), the seed Manager (view, create — B3) and a Barber. */
export const QR_PEOPLE: Readonly<Record<'kyawZin' | 'hnin' | 'aung' | 'zaw', MeResponse>> = {
  kyawZin: meOf({
    grants: ['view', 'create', 'delete'].map((verb) => grant(`attendance_qr.${verb}`, null)),
    branches_in_scope: [BRANCHES.B1, BRANCHES.B2, BRANCHES.B3],
  }),
  hnin: meOf({
    grants: ['view', 'create'].map((verb) => grant(`attendance_qr.${verb}`, [IDS.B3])),
  }),
  aung: meOf({ grants: [grant('sale.create', [IDS.B3])] }),
  // Ko Zaw — Manager at B1 (the add-attendance-clock "Another branch's manager" scenario).
  zaw: meOf({
    grants: ['view', 'create'].map((verb) => grant(`attendance_qr.${verb}`, [IDS.B1])),
    branches_in_scope: [BRANCHES.B1],
  }),
};
