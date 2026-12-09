import {
  type AttendanceEvidence,
  type AttendanceRecordPage,
  AttendanceExceptionStatus,
  type AttendanceToday,
  type Grant,
  type MeResponse,
  ScopeType,
  VisitStatus,
  attendanceEvidenceSchema,
  attendanceExceptionPageSchema,
  attendanceRecordPageSchema,
  attendanceSummarySchema,
  attendanceTodaySchema,
} from '@point/shared';

import { exceptionOf, recordOf } from './attendance-fixtures';
import { IDS, meOf } from './pos-fixtures';
import { BRANCHES } from './schedule-fixtures';

// add-attendance-records — the managers' screens' test data (spec-fixtures §9, Monday 05/Oct/2026 10:30 AM at B3:
// Ko Aung in since 8:55, Ko Min in since 10:12 with his LATE of 12, Ma Hnin late, U Kyaw Zin not yet). Each answer
// is parsed with the strict response schema, so a test never feeds a screen a shape the API cannot answer.

export const KO_MIN = { id: '0199a3f2-0000-7000-8003-00000000e005', display_name: 'Ko Min' };
export const MA_HNIN = { id: '0199a3f2-0000-7000-8003-00000000e002', display_name: 'Ma Hnin' };
export const KYAW_ZIN = { id: '0199a3f2-0000-7000-8003-00000000e001', display_name: 'U Kyaw Zin' };
export const AUNG = { id: IDS.AUNG, display_name: 'Ko Aung' };
export const MIN_RECORD_ID = '0199a3f2-0000-7000-800b-000000000002';
export const AUNG_RECORD_ID = '0199a3f2-0000-7000-800b-000000000001';
const LATE_ID = '0199a3f2-0000-7000-800d-000000000001';

const atB3 = (code: string): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: [IDS.B3],
});

/** The seed Manager's four codes at B3 (Ma Hnin), the "Attendance viewer" (`attendance.view` only), and Ko Aung with none. */
export const ATTENDANCE_PEOPLE: Readonly<Record<'hnin' | 'viewer' | 'aung', MeResponse>> = {
  hnin: meOf({
    grants: ['view', 'create', 'update', 'resolve'].map((verb) => atB3(`attendance.${verb}`)),
    branches_in_scope: [BRANCHES.B3],
  }),
  viewer: meOf({ grants: [atB3('attendance.view')], branches_in_scope: [BRANCHES.B3] }),
  aung: meOf({ grants: [atB3('sale.create')] }),
};

const listItem = (overrides: Record<string, unknown>) => ({
  id: MIN_RECORD_ID,
  employee: KO_MIN,
  branch_id: IDS.B3,
  business_date: '2026-10-05',
  clock_in_at: '2026-10-05T10:12:00+06:30',
  clock_out_at: null,
  method: 1,
  clock_out_source: null,
  late_minutes: 12,
  early_leave_minutes: 0,
  worked_minutes: null,
  clock_in_distance_meters: 44,
  corrected: false,
  voided: false,
  ...overrides,
});

export function todayOf(): AttendanceToday {
  const block = (start: string, end: string) => ({
    starts_at: `2026-10-05T${start}:00+06:30`,
    ends_at: `2026-10-05T${end}:00+06:30`,
  });
  return attendanceTodaySchema.parse({
    date: '2026-10-05',
    items: [
      {
        employee: AUNG,
        state: 'clocked_in',
        blocks: [block('08:00', '18:00')],
        record: listItem({
          id: AUNG_RECORD_ID,
          employee: AUNG,
          clock_in_at: '2026-10-05T08:55:00+06:30',
          late_minutes: 0,
        }),
        open_exceptions: [],
      },
      {
        employee: KO_MIN,
        state: 'clocked_in',
        blocks: [block('10:00', '20:00')],
        record: listItem({}),
        open_exceptions: [
          { id: LATE_ID, exception_type: 1, status: AttendanceExceptionStatus.OPEN, minutes: 12 },
        ],
      },
      {
        employee: MA_HNIN,
        state: 'late',
        blocks: [block('09:00', '18:00')],
        record: null,
        open_exceptions: [],
      },
      {
        employee: KYAW_ZIN,
        state: 'not_yet',
        blocks: [block('14:00', '18:00')],
        record: null,
        open_exceptions: [],
      },
    ],
  });
}

export function recordPageOf(items?: readonly Record<string, unknown>[]): AttendanceRecordPage {
  return attendanceRecordPageSchema.parse({
    items: items ?? [
      listItem({}),
      listItem({
        id: AUNG_RECORD_ID,
        employee: AUNG,
        clock_in_at: '2026-10-05T08:55:00+06:30',
        clock_out_at: '2026-10-05T18:00:00+06:30',
        late_minutes: 0,
        worked_minutes: 545,
      }),
    ],
    next_cursor: null,
    total: null,
  });
}

/** Ko Min's record in full: open since 10:12 with his LATE, or closed by hand at 8:00 PM. */
export const minRecordOf = (overrides: Record<string, unknown> = {}) =>
  recordOf({
    id: MIN_RECORD_ID,
    employee: KO_MIN,
    clock_in_at: '2026-10-05T10:12:00+06:30',
    late_minutes: 12,
    exceptions: [
      { id: LATE_ID, exception_type: 1, status: AttendanceExceptionStatus.OPEN, minutes: 12 },
    ],
    updated_at: '2026-10-05T10:12:00.456+06:30',
    ...overrides,
  });

export function evidenceOf(visits: number): AttendanceEvidence {
  return attendanceEvidenceSchema.parse({
    employee: { ...KO_MIN, employee_code: null },
    date: '2026-10-05',
    visits: Array.from({ length: visits }, (_, index) => ({
      visit_id: `0199a3f2-0000-7000-8005-00000000000${index + 1}`,
      branch_id: IDS.B3,
      status: VisitStatus.FINISHED,
      started_at: `2026-10-05T${10 + index}:20:00+06:30`,
      finished_at: `2026-10-05T${10 + index}:40:00+06:30`,
      role: 'performer',
    })),
    shifts: [],
    records: [],
  });
}

/** The exceptions page (P5.EXC.01): Ko Min's OPEN LATE of 12 and Ma Hnin's own OPEN LATE of 8 (no action for her). */
export const MIN_EXCEPTION_ID = '0199a3f2-0000-7000-800d-000000000001';
export const HNIN_EXCEPTION_ID = '0199a3f2-0000-7000-800d-000000000002';

export function exceptionPageOf(
  items: readonly Record<string, unknown>[] = [
    {},
    {
      id: HNIN_EXCEPTION_ID,
      employee: { id: IDS.AUNG, display_name: 'Ko Aung' },
      minutes: 8,
    },
  ],
) {
  return attendanceExceptionPageSchema.parse({
    items: items.map((overrides) => exceptionOf({ employee: KO_MIN, ...overrides })),
    next_cursor: null,
    total: null,
  });
}

export function summaryOf() {
  return attendanceSummarySchema.parse({
    month: '2026-10',
    items: [
      {
        employee: { ...KO_MIN, employee_code: null },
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
    ],
  });
}
