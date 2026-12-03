import {
  BookingStatus,
  type Grant,
  type Leave,
  type LeaveAffectedBooking,
  LeaveStatus,
  type MeResponse,
  ScopeType,
  leaveAffectedBookingSchema,
  leaveSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { TYPES } from './leave-type-fixtures';
import { IDS, meOf } from './pos-fixtures';

// add-leave-requests — the people and leaves of the leave screens' tests (spec-fixtures §2 / §10.3, Monday
// 05/Oct/2026): U Kyaw Zin is Admin at company scope (the five leave codes), Ma Hnin the seed Manager of
// B3 (the five codes at B3) and Ko Aung a Barber of B3 with no leave code (D-ROLE-09). Each leave is parsed
// with the strict response schema, so a test never feeds a screen a shape the API cannot answer.

const B3 = IDS.B3;
export const LEAVE_CODES = [
  'leave.view',
  'leave.create',
  'leave.update',
  'leave.delete',
  'leave.approve',
] as const;
const atB3 = (code: string): Grant => ({ code, scope_type: ScopeType.BRANCHES, branch_ids: [B3] });
const company = (code: string): Grant => ({ code, scope_type: ScopeType.COMPANY, branch_ids: [] });
const SETTINGS = { 'leave.half_day_cutoff_time': '13:00' };

const ids = FIXTURE_IDS;
export const USERS = { aung: ids.users.E004, hnin: ids.users.E002, kyawZin: ids.users.E001 };
export const EMPLOYEES = {
  aung: ids.employees.E004,
  hnin: ids.employees.E002,
  min: ids.employees.E005,
  kyawZin: ids.employees.E001,
};

export const LEAVE_PEOPLE: Readonly<Record<'kyawZin' | 'hnin' | 'aung', MeResponse>> = {
  kyawZin: meOf({
    user: { ...meOf().user, id: USERS.kyawZin, email: 'kyawzin@point.test' },
    employee: {
      ...meOf().employee,
      id: EMPLOYEES.kyawZin,
      employee_code: 'E001',
      name_mm: 'ဦးကျော်ဇင်',
      name_en: 'U Kyaw Zin',
    },
    grants: LEAVE_CODES.map(company),
    settings: SETTINGS,
  }),
  hnin: meOf({
    user: { ...meOf().user, id: USERS.hnin, email: 'hnin@point.test' },
    employee: {
      ...meOf().employee,
      id: EMPLOYEES.hnin,
      employee_code: 'E002',
      name_mm: 'မနှင်း',
      name_en: 'Ma Hnin',
    },
    grants: LEAVE_CODES.map(atB3),
    settings: SETTINGS,
  }),
  aung: meOf({ grants: [atB3('sale.create')], settings: SETTINGS }),
};

const PEOPLE = {
  aung: { id: EMPLOYEES.aung, name_mm: 'ကိုအောင်', name_en: 'Ko Aung' },
  hnin: { id: EMPLOYEES.hnin, name_mm: 'မနှင်း', name_en: 'Ma Hnin' },
  min: { id: EMPLOYEES.min, name_mm: 'ကိုမင်း', name_en: 'Ko Min' },
} as const;
const TYPE_OF = {
  paid: TYPES.paid,
  sick: TYPES.sick,
  training: TYPES.training,
} as const;

const AT = '2026-10-05T09:00:00.000+06:30';

export function leaveOf(
  id: string,
  who: keyof typeof PEOPLE,
  type: keyof typeof TYPE_OF,
  overrides: Partial<Leave> = {},
): Leave {
  const leaveType = TYPE_OF[type];
  return leaveSchema.parse({
    id,
    employee_id: PEOPLE[who].id,
    employee: PEOPLE[who],
    leave_type_id: leaveType.id,
    leave_type: {
      id: leaveType.id,
      name_mm: leaveType.name_mm,
      name_en: leaveType.name_en,
      is_paid: leaveType.is_paid,
    },
    start_date: '2026-10-08',
    end_date: '2026-10-08',
    day_portion: 1,
    status: LeaveStatus.PENDING,
    reason: null,
    requested_by_user_id: who === 'aung' ? USERS.aung : USERS.hnin,
    decided_by_user_id: null,
    decided_at: null,
    decision_note: null,
    cancelled_by_user_id: null,
    cancelled_at: null,
    created_at: AT,
    updated_at: AT,
    ...overrides,
  });
}

export const L = {
  // Ko Aung's own PENDING leave of 08/Oct (he asked for it).
  aung: '0199a3f2-0000-7000-8020-000000000001',
  // Ko Min's PENDING Sick leave of 12/Oct, asked by Ma Hnin on his behalf.
  min: '0199a3f2-0000-7000-8020-000000000002',
  // Ma Hnin's own PENDING leave of 12/Oct.
  hnin: '0199a3f2-0000-7000-8020-000000000003',
  // Ko Aung's APPROVED Training leave of 15/Oct.
  approved: '0199a3f2-0000-7000-8020-000000000004',
} as const;

export const LEAVES = {
  aung: leaveOf(L.aung, 'aung', 'paid'),
  min: leaveOf(L.min, 'min', 'sick', {
    start_date: '2026-10-12',
    end_date: '2026-10-12',
    requested_by_user_id: USERS.hnin,
  }),
  hnin: leaveOf(L.hnin, 'hnin', 'paid', { start_date: '2026-10-12', end_date: '2026-10-12' }),
  approved: leaveOf(L.approved, 'aung', 'training', {
    start_date: '2026-10-15',
    end_date: '2026-10-15',
    status: LeaveStatus.APPROVED,
    decided_by_user_id: USERS.hnin,
    decided_at: '2026-10-05T11:00:00.000+06:30',
    updated_at: '2026-10-05T11:00:00.000+06:30',
  }),
} as const;

const booking = (
  id: string,
  starts: string,
  ends: string,
  customer: string,
): LeaveAffectedBooking =>
  leaveAffectedBookingSchema.parse({
    booking_id: id,
    branch_id: B3,
    starts_at: starts,
    ends_at: ends,
    customer_name: customer,
    status: BookingStatus.BOOKED,
  });

/** The two bookings of Ko Aung on 08/Oct: Ma Su 10:00 AM, Ko Phyo 2:00 PM. */
export const AFFECTED = [
  booking(
    '0199a3f2-0000-7000-8021-000000000001',
    '2026-10-08T10:00:00+06:30',
    '2026-10-08T10:30:00+06:30',
    'Ma Su',
  ),
  booking(
    '0199a3f2-0000-7000-8021-000000000002',
    '2026-10-08T14:00:00+06:30',
    '2026-10-08T14:45:00+06:30',
    'Ko Phyo',
  ),
] as const;

export const page = (items: readonly Leave[], next: string | null = null) => ({
  items,
  next_cursor: next,
  total: null,
});

/** The pickable employees of B3 (P1.EMP.09). */
export const PICKABLE = [
  {
    id: EMPLOYEES.aung,
    employee_code: 'E004',
    name_mm: 'ကိုအောင်',
    name_en: 'Ko Aung',
    photo_url: null,
    display_name: 'Ko Aung',
    branch_ids: [B3],
  },
  {
    id: EMPLOYEES.min,
    employee_code: 'E005',
    name_mm: 'ကိုမင်း',
    name_en: 'Ko Min',
    photo_url: null,
    display_name: 'Ko Min',
    branch_ids: [B3],
  },
] as const;
