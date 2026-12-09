import { describe, expect, it } from 'vitest';

import {
  type CalendarBookingDto,
  type LeaveBlock,
  type Shift,
  BookingStatus,
  LeaveStatus,
} from '@point/shared';

type WholeBooking = Extract<CalendarBookingDto, { readonly redacted: false }>;

import { type SlotInput, slotMinutes, slotStartOf, slotState } from './slots';

// add-booking-calendar task 3.4 (tests first) — the slot rules of design D6 as a table: each reason, their order,
// the boundary strictly after now (D-BKG-23), the advance window (D-BKG-06), a closure, a leave (D-LV-04) and the
// recomputed `today` after 00:00 MMT. "Now" is 11:05 AM on Monday 05/Oct/2026; the window is 14 days.

const B3 = 'b3';
const AUNG = 'ko-aung';
const MIN = 'ko-min';
const at = (date: string, time: string) => new Date(`${date}T${time}:00+06:30`);
const NOW = at('2026-10-05', '11:05');

const shift = (employee_id: string, date: string, from: string, to: string): Shift => ({
  id: `${employee_id}-${date}`,
  employee_id,
  branch_id: B3,
  shift_date: date,
  starts_at: `${date}T${from}:00+06:30`,
  ends_at: `${date}T${to}:00+06:30`,
  source: 1,
  updated_at: '2026-10-01T00:00:00+06:30',
});

const dates = ['2026-10-05', '2026-10-06', '2026-10-13', '2026-10-19', '2026-10-20'];
const SHIFTS = [
  shift(AUNG, '2026-10-05', '09:00', '18:00'),
  shift(MIN, '2026-10-05', '12:00', '21:00'),
  ...dates
    .slice(1)
    .flatMap((date) => [shift(AUNG, date, '09:00', '21:00'), shift(MIN, date, '09:00', '21:00')]),
];
const LEAVES: LeaveBlock[] = [
  {
    leave_id: 'l1',
    employee_id: MIN,
    start_at: '2026-10-06T13:00:00+06:30',
    end_at: '2026-10-07T00:00:00+06:30',
    status: LeaveStatus.PENDING,
    leave_type_id: 'paid',
  },
];
const CLOSURES = [
  {
    branch_id: B3,
    date: '2026-10-13',
    notice_mm: 'ပိတ်ပါတယ်',
    notice_en: 'Closed for a staff event',
  },
];
const booking = (change: Partial<WholeBooking> = {}): CalendarBookingDto => ({
  id: 'bk1',
  branch_id: B3,
  booked_employee_id: AUNG,
  customer_name: 'Ma Su',
  starts_at: '2026-10-05T14:00:00+06:30',
  ends_at: '2026-10-05T14:30:00+06:30',
  block_starts_at: '2026-10-05T13:30:00+06:30',
  block_ends_at: '2026-10-05T15:00:00+06:30',
  status: BookingStatus.BOOKED,
  channel: 1,
  location_type: 2,
  services_label_mm: 'ဆံပင်ညှပ်',
  services_label_en: 'Haircut',
  redacted: false,
  ...change,
});

const state = (employeeId: string, date: string, time: string, change: Partial<SlotInput> = {}) =>
  slotState({
    employeeId,
    branchId: B3,
    slotStart: at(date, time),
    interval: 15,
    now: NOW,
    today: '2026-10-05',
    windowDays: 14,
    closures: CLOSURES,
    shifts: SHIFTS,
    leaves: LEAVES,
    items: [booking()],
    ...change,
  });

describe('add-booking-calendar · slotState — each reason', () => {
  it('a free slot inside the shift is bookable', () => {
    expect(state(AUNG, '2026-10-05', '11:30')).toBe('bookable');
  });

  it('Scenario: Just past and the next slot — at 11:05, 11:00 is past and 11:15 is bookable', () => {
    expect(state(AUNG, '2026-10-05', '11:00')).toBe('past');
    expect(state(AUNG, '2026-10-05', '11:15')).toBe('bookable');
  });

  it('Scenario: 11:15 is bookable at 11:14:59 and past at 11:15:00 — the boundary is strictly after now', () => {
    expect(state(AUNG, '2026-10-05', '11:15', { now: new Date('2026-10-05T11:14:59+06:30') })).toBe(
      'bookable',
    );
    expect(state(AUNG, '2026-10-05', '11:15', { now: new Date('2026-10-05T11:15:00+06:30') })).toBe(
      'past',
    );
  });

  it('Scenario: Off shift — Ko Aung at 6:00 PM, his Monday shift having ended at 6:00 PM', () => {
    expect(state(AUNG, '2026-10-05', '18:00')).toBe('offShift');
    expect(state(AUNG, '2026-10-05', '17:45')).toBe('bookable');
    expect(state(MIN, '2026-10-05', '11:30')).toBe('offShift');
  });

  it('Scenario: On leave — Ko Min at 2:00 PM on 06/Oct, inside his shift and his pending afternoon leave', () => {
    expect(state(MIN, '2026-10-06', '14:00', { now: new Date('2026-10-05T11:05:00+06:30') })).toBe(
      'onLeave',
    );
    expect(state(MIN, '2026-10-06', '12:45')).toBe('bookable');
    expect(state(MIN, '2026-10-06', '13:00')).toBe('onLeave');
  });

  it('Scenario: The advance window — 19/Oct (05/Oct + 14) is bookable, 20/Oct is outside', () => {
    expect(state(AUNG, '2026-10-19', '11:00')).toBe('bookable');
    expect(state(AUNG, '2026-10-20', '11:00')).toBe('outsideWindow');
  });

  it('Scenario: A closure day — 13/Oct is closed at Point 3.0 and no other branch is', () => {
    expect(state(AUNG, '2026-10-13', '11:00')).toBe('closed');
    expect(
      state(AUNG, '2026-10-13', '11:00', {
        branchId: 'b1',
        shifts: [{ ...shift(AUNG, '2026-10-13', '09:00', '21:00'), branch_id: 'b1' }],
      }),
    ).toBe('bookable');
  });

  it('a slot under a booking block is busy — the 1:30 PM travel part included — and its neighbours are not', () => {
    expect(state(AUNG, '2026-10-05', '13:30')).toBe('busy');
    expect(state(AUNG, '2026-10-05', '14:15')).toBe('busy');
    expect(state(AUNG, '2026-10-05', '14:45')).toBe('busy');
    expect(state(AUNG, '2026-10-05', '15:00')).toBe('bookable');
    // the slot 1:15 – 1:30 PM ends where the block begins: not overlapping
    expect(state(AUNG, '2026-10-05', '13:15')).toBe('bookable');
  });

  it('a block of another employee, or a cancelled booking, does not make a slot busy', () => {
    expect(
      state(MIN, '2026-10-06', '12:00', { items: [booking({ booked_employee_id: AUNG })] }),
    ).toBe('bookable');
    expect(
      state(AUNG, '2026-10-05', '14:15', { items: [booking({ status: BookingStatus.CANCELLED })] }),
    ).toBe('bookable');
  });

  it('a redacted block of the employee at another branch is busy', () => {
    const away: CalendarBookingDto = {
      id: null,
      branch_id: 'b1',
      booked_employee_id: AUNG,
      customer_name: null,
      starts_at: null,
      ends_at: null,
      block_starts_at: '2026-10-05T12:00:00+06:30',
      block_ends_at: '2026-10-05T12:30:00+06:30',
      status: null,
      channel: null,
      location_type: null,
      services_label_mm: null,
      services_label_en: null,
      redacted: true,
    };
    expect(state(AUNG, '2026-10-05', '12:00', { items: [away] })).toBe('busy');
    expect(state(AUNG, '2026-10-05', '12:30', { items: [away] })).toBe('bookable');
  });
});

describe('add-booking-calendar · slotState — the order of the reasons', () => {
  it('busy comes before closed, closed before the window, the window before past, past before leave and shift', () => {
    const everything = { now: at('2026-10-20', '23:00'), today: '2026-10-05' };
    // 13/Oct is closed, outside no window, and in the past of that `now`: closed wins over past.
    expect(state(AUNG, '2026-10-13', '11:00', everything)).toBe('closed');
    // 20/Oct: outside the window and past (now is later): the window wins.
    expect(state(AUNG, '2026-10-20', '11:00', everything)).toBe('outsideWindow');
    // On leave and past: past wins.
    expect(state(MIN, '2026-10-06', '14:00', { now: at('2026-10-06', '16:00') })).toBe('past');
    // On leave and off shift (the leave outside the shift): leave wins.
    expect(state(MIN, '2026-10-06', '14:00', { shifts: [], leaves: LEAVES })).toBe('onLeave');
    // A booking block in a closed day: busy wins.
    expect(
      state(AUNG, '2026-10-13', '11:00', {
        items: [
          booking({
            block_starts_at: '2026-10-13T10:45:00+06:30',
            block_ends_at: '2026-10-13T11:30:00+06:30',
          }),
        ],
      }),
    ).toBe('busy');
  });

  it('Scenario: Midnight on an open screen — today is recomputed, so 20/Oct is inside the window on 06/Oct', () => {
    expect(state(AUNG, '2026-10-20', '11:00', { today: '2026-10-05' })).toBe('outsideWindow');
    expect(
      state(AUNG, '2026-10-20', '11:00', { today: '2026-10-06', now: at('2026-10-06', '00:01') }),
    ).toBe('bookable');
  });
});

describe('add-booking-calendar · the rows of the axis', () => {
  it('lists the first minute of every row and turns it into an instant of the date', () => {
    const axis = { start: 540, end: 600, interval: 15, rows: 4 };
    expect(slotMinutes(axis)).toStrictEqual([540, 555, 570, 585]);
    expect(slotStartOf('2026-10-05', 555).toISOString()).toBe('2026-10-05T02:45:00.000Z');
  });
});
