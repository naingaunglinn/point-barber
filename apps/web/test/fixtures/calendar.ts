import {
  type CalendarBookingDto,
  type EmployeePickDto,
  type LeaveType,
  type MeResponse,
  type Roster,
  type Grant,
  BookingStatus,
  LeaveTypeStatus,
  ScopeType,
  calendarBookingSchema,
  employeePickSchema,
  leaveTypeSchema,
  rosterSchema,
} from '@point/shared';

import { meOf } from '../pos-fixtures';
import { B1, B3, BRANCHES, EMPLOYEES } from '../schedule-fixtures';

// add-booking-calendar — the calendar scenario of Monday 05/Oct/2026 at Point 3.0 for the web tests (design
// "Scenario rows" · spec-fixtures §10.2 / §10.6): the shifts of the Monday variant, the booking rows the feed
// answers to Ma Hnin, the picker's names and the seeded Paid leave. Each builder parses its result with the strict
// schema, so a test never feeds the screens a shape the API cannot answer.

export { B1, B3, BRANCHES, EMPLOYEES };

export const CAL_PEOPLE = {
  zin: EMPLOYEES.zin,
  hnin: '0199a3f2-0000-7000-8003-00000000e002',
  aung: EMPLOYEES.aung,
  min: '0199a3f2-0000-7000-8003-00000000e005',
  thida: EMPLOYEES.thida,
} as const;

const pick = (id: string, code: string, name: string): EmployeePickDto =>
  employeePickSchema.parse({
    id,
    employee_code: code,
    name_mm: name,
    name_en: name,
    photo_url: null,
    display_name: name,
    branch_ids: [B3],
  });
export const PICKER = [
  pick(CAL_PEOPLE.min, 'E005', 'Ko Min'),
  pick(CAL_PEOPLE.zin, 'E001', 'U Kyaw Zin'),
  pick(CAL_PEOPLE.hnin, 'E002', 'Ma Hnin'),
  pick(CAL_PEOPLE.aung, 'E004', 'Ko Aung'),
];

const at = (time: string, date = '2026-10-05') => `${date}T${time}:00+06:30`;
const shift = (
  n: number,
  employee: string,
  branch: string,
  from: string,
  to: string,
  date = '2026-10-05',
) => ({
  id: `0199a3f2-0000-7000-8004-${String(n).padStart(12, '0')}`,
  employee_id: employee,
  branch_id: branch,
  shift_date: date,
  starts_at: at(from, date),
  ends_at: at(to, date),
  source: 1,
  schedule_pattern_id: null,
  updated_at: '2026-10-01T00:00:00+06:30',
});

/** The Monday variant of design "Scenario rows". */
export const MONDAY_SHIFTS = [
  shift(1, CAL_PEOPLE.aung, B3, '09:00', '18:00'),
  shift(2, CAL_PEOPLE.min, B3, '12:00', '21:00'),
  shift(3, CAL_PEOPLE.zin, B1, '09:00', '11:00'),
  shift(4, CAL_PEOPLE.zin, B3, '12:00', '18:00'),
];

/** The same people on Tuesday 06/Oct/2026: Ko Aung 9:00 AM – 6:00 PM at Point 3.0, nothing booked. */
export const TUESDAY_ROSTER: Roster = rosterSchema.parse({
  items: [shift(5, CAL_PEOPLE.aung, B3, '09:00', '18:00', '2026-10-06')],
  leaves: [],
  closures: [],
});

export const MONDAY_ROSTER: Roster = rosterSchema.parse({
  items: MONDAY_SHIFTS.filter((s) => s.branch_id === B3),
  leaves: [],
  closures: [],
});

export const PAID_LEAVE: LeaveType = leaveTypeSchema.parse({
  id: '0199a3f2-0000-7000-8010-000000000001',
  name_mm: 'လစာရခွင့်',
  name_en: 'Paid leave',
  is_paid: true,
  sort_order: 1,
  status: LeaveTypeStatus.ACTIVE,
  archived_at: null,
  updated_at: '2026-10-01T00:00:00+06:30',
});

const bk = (n: number) => `0199a3f2-0000-7000-800c-${String(n).padStart(12, '0')}`;
const whole = (change: Record<string, unknown>): CalendarBookingDto =>
  calendarBookingSchema.parse({
    branch_id: B3,
    customer_name: 'Ma Su',
    status: BookingStatus.BOOKED,
    channel: 2,
    location_type: 1,
    services_label_mm: 'ဆံပင်ညှပ်',
    services_label_en: 'Haircut',
    redacted: false,
    ...change,
  });

/** A booking like `base` with other members, parsed again so it stays a member of the union (a spread would not). */
export const variantOf = (
  base: CalendarBookingDto,
  change: Record<string, unknown>,
): CalendarBookingDto => calendarBookingSchema.parse({ ...base, ...change });

export const BOOKINGS = {
  /** (1) Ma Su · Ko Aung · 10:00 – 10:45, Haircut + Shave. */
  su: whole({
    id: bk(1),
    booked_employee_id: CAL_PEOPLE.aung,
    starts_at: at('10:00'),
    ends_at: at('10:45'),
    block_starts_at: at('10:00'),
    block_ends_at: at('10:45'),
    services_label_mm: 'ဆံပင်ညှပ်, မုတ်ဆိတ်ရိတ်',
    services_label_en: 'Haircut, Shave',
  }),
  /** (2) Ko Phyo · Ko Aung · online, at home · 2:00 – 2:30, block 1:30 – 3:00. */
  phyoHome: whole({
    id: bk(2),
    booked_employee_id: CAL_PEOPLE.aung,
    customer_name: 'Ko Phyo',
    starts_at: at('14:00'),
    ends_at: at('14:30'),
    block_starts_at: at('13:30'),
    block_ends_at: at('15:00'),
    channel: 1,
    location_type: 2,
  }),
  /** (4) Ko Phyo · U Kyaw Zin · 1:00 – 1:15, Shave. */
  phyoZin: whole({
    id: bk(4),
    booked_employee_id: CAL_PEOPLE.zin,
    customer_name: 'Ko Phyo',
    starts_at: at('13:00'),
    ends_at: at('13:15'),
    block_starts_at: at('13:00'),
    block_ends_at: at('13:15'),
    services_label_mm: 'မုတ်ဆိတ်ရိတ်',
    services_label_en: 'Shave',
  }),
  /** (3) Ma Su · U Kyaw Zin at Point 1.0 · 10:00 – 10:30, COMPLETED — redacted for Ma Hnin. */
  zinB1Redacted: calendarBookingSchema.parse({
    id: null,
    branch_id: B1,
    booked_employee_id: CAL_PEOPLE.zin,
    customer_name: null,
    starts_at: null,
    ends_at: null,
    block_starts_at: at('10:00'),
    block_ends_at: at('10:30'),
    status: null,
    channel: null,
    location_type: null,
    services_label_mm: null,
    services_label_en: null,
    redacted: true,
  }),
  /** The same booking whole, as U Kyaw Zin reads it. */
  zinB1Whole: whole({
    id: bk(3),
    branch_id: B1,
    booked_employee_id: CAL_PEOPLE.zin,
    starts_at: at('10:00'),
    ends_at: at('10:30'),
    block_starts_at: at('10:00'),
    block_ends_at: at('10:30'),
    status: BookingStatus.COMPLETED,
  }),
};

/** What the feed answers to Ma Hnin on Monday 05/Oct/2026 at Point 3.0 — 4 items. */
export const MONDAY_FEED_FOR_HNIN: CalendarBookingDto[] = [
  BOOKINGS.su,
  BOOKINGS.zinB1Redacted,
  BOOKINGS.phyoZin,
  BOOKINGS.phyoHome,
];

const grant = (code: string, branch: string = B3): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: [branch],
});
const SETTINGS = { 'booking.advance_window_days': 14, 'booking.slot_interval_minutes': 15 };

/** Ma Hnin — the Manager of Point 3.0: the four booking codes. */
export const HNIN_ME: MeResponse = meOf({
  employee: { ...meOf().employee, id: CAL_PEOPLE.hnin, employee_code: 'E002', name_en: 'Ma Hnin' },
  grants: ['view', 'create', 'update', 'delete'].map((code) => grant(`booking.${code}`)),
  branches_in_scope: [BRANCHES.B3],
  settings: SETTINGS,
});
/** Ko Aung — a Barber of Point 3.0: `booking.view` only. */
export const AUNG_ME: MeResponse = meOf({
  grants: [grant('booking.view')],
  branches_in_scope: [BRANCHES.B3],
  settings: SETTINGS,
});
/** Ma Thida — no role: no booking code. */
export const THIDA_ME: MeResponse = meOf({
  employee: {
    ...meOf().employee,
    id: CAL_PEOPLE.thida,
    employee_code: 'E008',
    name_en: 'Ma Thida',
  },
  grants: [],
  branches_in_scope: [BRANCHES.B3],
  settings: SETTINGS,
});

/** The feed, roster and picker URLs of a day at a branch, as the screen asks for them. */
export const urls = (date: string, branch: string = B3) => ({
  feed: `GET /api/v1/calendar/bookings?branch_id=${branch}&from=${date}&to=${date}`,
  roster: `GET /api/v1/schedule/shifts?branch_id=${branch}&from=${date}&to=${date}`,
  names: `GET /api/v1/employees/pickable?branch_id=${branch}&date=${date}`,
});
export const LEAVE_TYPES_URL = 'GET /api/v1/leave-types?status=0&status=1';
export const BRANCHES_URL = 'GET /api/v1/branches';
