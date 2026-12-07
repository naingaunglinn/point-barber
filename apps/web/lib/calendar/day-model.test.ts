import { describe, expect, it } from 'vitest';

import {
  type CalendarBookingDto,
  type LeaveBlock,
  type LeaveType,
  type Shift,
  BookingStatus,
  LeaveStatus,
  LeaveTypeStatus,
} from '@point/shared';

type WholeBooking = Extract<CalendarBookingDto, { readonly redacted: false }>;

import { dayModelOf } from './day-model';

// add-booking-calendar tasks 3.2 – 3.3 and 4.2 – 4.4 — what the Day view draws on the calendar scenario rows:
// the axis and the columns of Monday 05/Oct/2026 at Point 3.0, each column's hatched time, its blocks and leave.

const B1 = 'b1';
const B3 = 'b3';
const at = (time: string, date = '2026-10-05') => `${date}T${time}:00+06:30`;
const shift = (
  employee_id: string,
  branch_id: string,
  from: string,
  to: string,
  date = '2026-10-05',
): Shift => ({
  id: `${employee_id}-${branch_id}-${from}`,
  employee_id,
  branch_id,
  shift_date: date,
  starts_at: at(from, date),
  ends_at: at(to, date),
  source: 1,
  updated_at: at('00:00', '2026-10-01'),
});
const person = (id: string, employee_code: string, display_name: string) => ({
  id,
  employee_code,
  display_name,
  photo_url: null,
});
const PEOPLE = [
  person('min', 'E005', 'Ko Min'),
  person('hnin', 'E002', 'Ma Hnin'),
  person('aung', 'E004', 'Ko Aung'),
  person('zin', 'E001', 'U Kyaw Zin'),
];
const whole = (
  id: string,
  employee: string,
  branch: string,
  from: string,
  to: string,
  change: Partial<WholeBooking> = {},
): CalendarBookingDto =>
  ({
    id,
    branch_id: branch,
    booked_employee_id: employee,
    customer_name: 'Ma Su',
    starts_at: at(from),
    ends_at: at(to),
    block_starts_at: at(from),
    block_ends_at: at(to),
    status: BookingStatus.BOOKED,
    channel: 2,
    location_type: 1,
    services_label_mm: 'ဆံပင်ညှပ်',
    services_label_en: 'Haircut',
    redacted: false,
    ...change,
  }) as CalendarBookingDto;
const away = (employee: string, from: string, to: string): CalendarBookingDto => ({
  id: null,
  branch_id: B1,
  booked_employee_id: employee,
  customer_name: null,
  starts_at: null,
  ends_at: null,
  block_starts_at: at(from),
  block_ends_at: at(to),
  status: null,
  channel: null,
  location_type: null,
  services_label_mm: null,
  services_label_en: null,
  redacted: true,
});
const BRANCHES = [
  { id: B1, name_mm: 'ပွိုင့် ၁.၀', name_en: 'Point 1.0' },
  { id: B3, name_mm: 'ပွိုင့် ၃.၀', name_en: 'Point 3.0' },
];
const PAID: LeaveType = {
  id: 'paid',
  name_mm: 'လစာရခွင့်',
  name_en: 'Paid leave',
  is_paid: true,
  sort_order: 1,
  status: LeaveTypeStatus.ACTIVE,
  archived_at: null,
  updated_at: at('00:00', '2026-10-01'),
};

const MONDAY = {
  date: '2026-10-05',
  branchId: B3,
  interval: 15,
  locale: 'en' as const,
  shifts: [
    shift('aung', B3, '09:00', '18:00'),
    shift('min', B3, '12:00', '21:00'),
    shift('zin', B1, '09:00', '11:00'),
    shift('zin', B3, '12:00', '18:00'),
    shift('htet', B1, '09:00', '18:00'),
  ],
  leaves: [] as LeaveBlock[],
  items: [
    whole('su', 'aung', B3, '10:00', '10:45'),
    whole('phyo-home', 'aung', B3, '14:00', '14:30', {
      block_starts_at: at('13:30'),
      block_ends_at: at('15:00'),
      location_type: 2,
      channel: 1,
    }),
    away('zin', '10:00', '10:30'),
    whole('phyo-zin', 'zin', B3, '13:00', '13:15'),
  ],
  people: PEOPLE,
  leaveTypes: [PAID],
  branches: BRANCHES,
};

describe('add-booking-calendar · dayModelOf', () => {
  it('Scenario: Monday at Point 3.0 — three columns, the axis 9:00 AM – 9:00 PM with 48 rows', () => {
    const model = dayModelOf(MONDAY);
    expect(model.columns.map((c) => [c.column.code, c.column.display_name])).toStrictEqual([
      ['E001', 'U Kyaw Zin'],
      ['E004', 'Ko Aung'],
      ['E005', 'Ko Min'],
    ]);
    expect(model.axis).toStrictEqual({ start: 540, end: 1_260, interval: 15, rows: 48 });
  });

  it('U Kyaw Zin: only his Point 3.0 shift counts, and his Point 1.0 booking is an "At branch" entry', () => {
    const zin = dayModelOf(MONDAY).columns[0];
    expect(zin?.shiftSpans).toStrictEqual([{ start: 720, end: 1_080 }]);
    expect(zin?.entries.map((e) => [e.kind, e.key, e.start, e.end])).toStrictEqual([
      ['away', `${B1}-${at('10:00')}`, 600, 630],
      ['booking', 'phyo-zin', 780, 795],
    ]);
    const entry = zin?.entries[0];
    expect(entry?.kind === 'away' ? entry.branchName : null).toBe('Point 1.0');
  });

  it('Ko Aung: the home booking keeps its block, 1:30 – 3:00 PM, around its 2:00 – 2:30 PM core', () => {
    const aung = dayModelOf(MONDAY).columns[1];
    const home = aung?.entries.find((e) => e.key === 'phyo-home');
    expect([home?.start, home?.end]).toStrictEqual([810, 900]);
    expect(
      home?.kind === 'booking' ? [home.item.starts_at, home.item.ends_at] : null,
    ).toStrictEqual([at('14:00'), at('14:30')]);
  });

  it('Scenario: A booking without a shift keeps its column, wholly off shift, with its 7:00 PM booking', () => {
    const model = dayModelOf({
      ...MONDAY,
      items: [...MONDAY.items, whole('hnin-7', 'hnin', B3, '19:00', '19:30')],
    });
    expect(model.columns.map((c) => c.column.code)).toStrictEqual(['E001', 'E002', 'E004', 'E005']);
    expect(model.columns[1]?.shiftSpans).toStrictEqual([]);
    expect(model.columns[1]?.entries.map((e) => e.key)).toStrictEqual(['hnin-7']);
  });

  it('Scenario: Another interval — 24 rows at 30 minutes on 06/Oct, base shifts 9:00 AM – 9:00 PM', () => {
    const model = dayModelOf({
      ...MONDAY,
      date: '2026-10-06',
      interval: 30,
      shifts: [
        shift('aung', B3, '09:00', '21:00', '2026-10-06'),
        shift('min', B3, '09:00', '21:00', '2026-10-06'),
      ],
      items: [],
    });
    expect(model.axis).toMatchObject({ start: 540, end: 1_260, rows: 24 });
  });

  it('Scenario: A pending half-day and an approved full day — blocks clipped to the axis, one flagged', () => {
    const shifts = (date: string) => [
      shift('aung', B3, '09:00', '21:00', date),
      shift('min', B3, '09:00', '21:00', date),
    ];
    const pending = dayModelOf({
      ...MONDAY,
      date: '2026-10-06',
      shifts: shifts('2026-10-06'),
      items: [],
      leaves: [
        {
          leave_id: 'l1',
          employee_id: 'min',
          start_at: at('13:00', '2026-10-06'),
          end_at: at('00:00', '2026-10-07'),
          status: LeaveStatus.PENDING,
          leave_type_id: 'paid',
        },
      ],
    });
    const min = pending.columns[1]?.entries[0];
    expect([min?.kind, min?.start, min?.end]).toStrictEqual(['leave', 780, 1_260]);
    expect(min?.kind === 'leave' ? [min.label, min.pending] : null).toStrictEqual([
      'Paid leave',
      true,
    ]);

    const approved = dayModelOf({
      ...MONDAY,
      date: '2026-10-07',
      shifts: shifts('2026-10-07'),
      items: [],
      leaves: [
        {
          leave_id: 'l2',
          employee_id: 'aung',
          start_at: at('00:00', '2026-10-07'),
          end_at: at('00:00', '2026-10-08'),
          status: LeaveStatus.APPROVED,
          leave_type_id: 'paid',
        },
      ],
    });
    const aung = approved.columns[0]?.entries[0];
    expect([aung?.start, aung?.end]).toStrictEqual([540, 1_260]);
    expect(aung?.kind === 'leave' ? aung.pending : null).toBe(false);
  });

  it('a leave of an unknown type has no label, so the block says "Leave"', () => {
    const model = dayModelOf({
      ...MONDAY,
      leaveTypes: [],
      leaves: [
        {
          leave_id: 'l3',
          employee_id: 'aung',
          start_at: at('13:00'),
          end_at: at('15:00'),
          status: LeaveStatus.APPROVED,
          leave_type_id: 'gone',
        },
      ],
    });
    const entry = model.columns[1]?.entries.find((e) => e.kind === 'leave');
    expect(entry?.kind === 'leave' ? entry.label : 'x').toBeNull();
  });

  it('Scenario: Nobody works at Point 2.0 — no columns and no axis', () => {
    expect(dayModelOf({ ...MONDAY, branchId: 'b2', items: [] })).toStrictEqual({
      axis: null,
      columns: [],
    });
  });
});
