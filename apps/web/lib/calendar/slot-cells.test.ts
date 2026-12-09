import { describe, expect, it } from 'vitest';

import {
  type CalendarBookingDto,
  type LeaveBlock,
  type Roster,
  type Shift,
  BookingStatus,
} from '@point/shared';

import { axisOf, shiftSpan } from './layout';
import { slotCellsOf } from './slot-cells';

// add-booking-calendar task 5.1 — the free-slot layer of Ko Aung's Monday 05/Oct/2026 column at Point 3.0
// (shift 9:00 AM – 6:00 PM, interval 15, "now" 11:05 AM): the state of every row, the busy rows left out.

const B3 = 'b3';
const AUNG = 'aung';
const at = (time: string, date = '2026-10-05') => `${date}T${time}:00+06:30`;
const SHIFT: Shift = {
  id: 's1',
  employee_id: AUNG,
  branch_id: B3,
  shift_date: '2026-10-05',
  starts_at: at('09:00'),
  ends_at: at('18:00'),
  source: 1,
  updated_at: at('00:00', '2026-10-01'),
};
const BOOKING = {
  id: 'bk1',
  branch_id: B3,
  booked_employee_id: AUNG,
  status: BookingStatus.CANCELLED,
  redacted: false,
  block_starts_at: at('10:00'),
  block_ends_at: at('10:45'),
} as unknown as CalendarBookingDto;
const NO_LEAVES: readonly LeaveBlock[] = [];
const NO_CLOSURES: Roster['closures'] = [];

const cells = (change: Partial<Parameters<typeof slotCellsOf>[0]> = {}) => {
  const axis = axisOf([shiftSpan(SHIFT, '2026-10-05')], 15);
  if (axis === null) throw new Error('no axis');
  return slotCellsOf({
    employeeId: AUNG,
    branchId: B3,
    date: '2026-10-05',
    axis,
    now: new Date(at('11:05')),
    today: '2026-10-05',
    windowDays: 14,
    closures: NO_CLOSURES,
    shifts: [SHIFT],
    leaves: NO_LEAVES,
    items: [BOOKING],
    ...change,
  });
};
const stateAt = (all: ReturnType<typeof cells>, time: string) =>
  all.find((cell) => cell.startsAt === at(time))?.state;

describe('add-booking-calendar · slotCellsOf — Ko Aung on 05/Oct/2026 at 11:05 AM', () => {
  it('Scenario: 11:00 AM has passed, 11:15 AM is the first bookable start', () => {
    const all = cells();
    expect(stateAt(all, '11:00')).toBe('past');
    expect(stateAt(all, '11:15')).toBe('bookable');
    expect(stateAt(all, '11:30')).toBe('bookable');
  });

  it('Scenario: from the end of the shift (here 5:00 PM) every row to the end of the axis is off shift', () => {
    const all = cells({ shifts: [{ ...SHIFT, ends_at: at('17:00') }] });
    expect(stateAt(all, '17:00')).toBe('offShift');
    expect(stateAt(all, '17:45')).toBe('offShift');
    expect(all.at(-1)?.startsAt).toBe(at('17:45'));
  });

  it('Scenario: the rows under the 10:00 AM booking are left out; the wire start of each cell is Myanmar time', () => {
    const all = cells({ now: new Date(at('08:00')) });
    expect(stateAt(all, '10:00')).toBeUndefined();
    expect(stateAt(all, '10:30')).toBeUndefined();
    expect(stateAt(all, '10:45')).toBe('bookable');
    expect(all[0]?.startsAt).toBe(at('09:00'));
    expect(all[0]?.row).toBe(0);
  });

  it('Scenario: a closure day is closed for every row', () => {
    const all = cells({ closures: [{ branch_id: B3, date: '2026-10-05', notice_en: 'Closed' }] });
    expect(new Set(all.map((cell) => cell.state))).toStrictEqual(new Set(['closed']));
  });
});
