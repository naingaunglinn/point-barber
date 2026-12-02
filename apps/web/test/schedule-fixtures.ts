import {
  type BranchAssignment,
  type BranchSummary,
  type EmployeeListItem,
  type Grant,
  type MeResponse,
  type PatternSet,
  type Roster,
  BranchStatus,
  EmployeeStatus,
  ScopeType,
  UserStatus,
  branchAssignmentSchema,
  employeeListItemSchema,
  patternSetSchema,
  rosterSchema,
} from '@point/shared';

import { IDS, meOf } from './pos-fixtures';

// add-schedule-patterns — the people, branches and pattern sets of the Team › Schedule and My schedule tests
// (spec-fixtures §2 / §10.1, Monday 05/Oct/2026): U Kyaw Zin is Admin at company scope (both schedule codes),
// Ma Hnin the seed Manager of B3, Ko Aung a Barber of B3 with no schedule code (D-ROLE-09). Each answer is
// parsed with the strict response schema, so a test never feeds a screen a shape the API cannot answer.

export const B1 = '0199a3f2-0000-7000-8001-0000000000b1';
export const B2 = '0199a3f2-0000-7000-8001-0000000000b2';
export const B3 = IDS.B3;

const branch = (id: string, code: string, name_mm: string, name_en: string): BranchSummary => ({
  id,
  code,
  name_mm,
  name_en,
  phone: null,
  status: BranchStatus.ACTIVE,
  is_public: true,
});
export const BRANCHES = {
  B1: branch(B1, 'B1', 'ပွိုင့် ၁.၀', 'Point 1.0'),
  B2: branch(B2, 'B2', 'ပွိုင့် ၂.၀', 'Point 2.0'),
  B3: branch(B3, 'B3', 'ပွိုင့် ၃.၀', 'Point 3.0'),
} as const;

const company = (code: string): Grant => ({ code, scope_type: ScopeType.COMPANY, branch_ids: [] });
const atB3 = (code: string): Grant => ({ code, scope_type: ScopeType.BRANCHES, branch_ids: [B3] });
const WINDOW = { 'booking.advance_window_days': 14 };

export const SCHEDULE_PEOPLE: Readonly<Record<'kyawZin' | 'hnin' | 'viewer' | 'aung', MeResponse>> =
  {
    kyawZin: meOf({
      grants: [company('schedule.view'), company('schedule.update')],
      branches_in_scope: [BRANCHES.B1, BRANCHES.B2, BRANCHES.B3],
      settings: WINDOW,
    }),
    hnin: meOf({
      grants: [atB3('schedule.view'), atB3('schedule.update')],
      branches_in_scope: [BRANCHES.B3],
      settings: WINDOW,
    }),
    /** `schedule.view` only: the patterns as text. */
    viewer: meOf({ grants: [atB3('schedule.view')], settings: WINDOW }),
    aung: meOf({ grants: [atB3('sale.create')], settings: WINDOW }),
  };

export const EMPLOYEES = {
  aung: '0199a3f2-0000-7000-8003-00000000e004',
  thida: '0199a3f2-0000-7000-8003-00000000e008',
  zin: '0199a3f2-0000-7000-8003-00000000e001',
} as const;

const person = (id: string, code: string, name_en: string): EmployeeListItem =>
  employeeListItemSchema.parse({
    id,
    employee_code: code,
    name_mm: name_en,
    name_en,
    photo_url: null,
    phone: null,
    status: EmployeeStatus.ACTIVE,
    login_status: UserStatus.ACTIVE,
    branches: [],
    roles: [],
    join_date: null,
  });
export const PEOPLE = {
  aung: person(EMPLOYEES.aung, 'E004', 'Ko Aung'),
  thida: person(EMPLOYEES.thida, 'E008', 'Ma Thida'),
  zin: person(EMPLOYEES.zin, 'E001', 'U Kyaw Zin'),
} as const;

export const assignment = (
  summary: BranchSummary,
  members: { from?: string; to?: string | null } = {},
): BranchAssignment =>
  branchAssignmentSchema.parse({
    id: `0199a3f2-0000-7000-800b-${summary.id.slice(-12)}`,
    branch: summary,
    effective_from: members.from ?? '2026-09-01',
    effective_to: members.to ?? null,
  });

/** A set from `2026-09-01` with the same segment on each of `days` (an empty set when `days` is none). */
export const patternOf = (
  employeeId: string,
  days: readonly number[],
  hours: readonly [string, string] = ['09:00', '21:00'],
  branchId: string = B3,
): PatternSet =>
  patternSetSchema.parse({
    employee_id: employeeId,
    effective_from: days.length === 0 ? null : '2026-09-01',
    effective_to: null,
    days: days.map((day_of_week) => ({
      day_of_week,
      segments: [{ branch_id: branchId, start_time: hours[0], end_time: hours[1] }],
    })),
  });

/** The roster of P2.SHF.02: one shift at B3 on each of `dates`, 9:00 AM – 9:00 PM, and the closures. */
export const rosterOf = (
  dates: readonly string[],
  closures: Roster['closures'] = [],
  branchId: string = B3,
): Roster =>
  rosterSchema.parse({
    items: dates.map((date, i) => ({
      id: `0199a3f2-0000-7000-8004-${String(i + 1).padStart(12, '0')}`,
      employee_id: EMPLOYEES.aung,
      branch_id: branchId,
      shift_date: date,
      starts_at: `${date}T09:00:00+06:30`,
      ends_at: `${date}T21:00:00+06:30`,
      source: 1,
      schedule_pattern_id: null,
      updated_at: '2026-10-05T00:30:00+06:30',
    })),
    leaves: [],
    closures,
  });
