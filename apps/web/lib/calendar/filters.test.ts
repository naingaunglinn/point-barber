import { describe, expect, it } from 'vitest';

import { BookingStatus, type CalendarBookingDto, type Shift } from '@point/shared';

import { BOOKINGS, B3, CAL_PEOPLE } from '../../test/fixtures/calendar';
import { DEFAULT_STATUSES } from './url-state';
import { applyFilters, feedParams } from './filters';
import { listRows } from './list-rows';

// add-booking-calendar-views task 1.4 (tests first) — `listRows`, `applyFilters` and `feedParams` on the scenario
// rows of Monday 05/Oct/2026 at Point 3.0 (spec "Calendar list view …" · "Calendar barber and status filters").

const shift = (employee: string): Shift => ({
  id: `s-${employee}`,
  employee_id: employee,
  branch_id: B3,
  shift_date: '2026-10-05',
  starts_at: '2026-10-05T09:00:00+06:30',
  ends_at: '2026-10-05T18:00:00+06:30',
  source: 1,
  updated_at: '2026-10-01T00:00:00+06:30',
});
// Ko Phyo's 4:00 PM – 4:40 PM booking with Ko Min, cancelled (the status filter scenario).
const cancelled: CalendarBookingDto = {
  ...BOOKINGS.phyoZin,
  id: 'cancelled',
  booked_employee_id: CAL_PEOPLE.min,
  status: BookingStatus.CANCELLED,
  starts_at: '2026-10-05T16:00:00+06:30',
  ends_at: '2026-10-05T16:40:00+06:30',
  block_starts_at: '2026-10-05T16:00:00+06:30',
  block_ends_at: '2026-10-05T16:40:00+06:30',
};
const FEED = [BOOKINGS.su, BOOKINGS.zinB1Redacted, BOOKINGS.phyoZin, BOOKINGS.phyoHome];

describe('add-booking-calendar-views · listRows', () => {
  it('Scenario: Monday at Point 3.0 — the 3 rows in time order; the redacted Point 1.0 item is no row', () => {
    expect(listRows(FEED, { branchId: B3 }).map((row) => row.id)).toStrictEqual([
      BOOKINGS.su.id,
      BOOKINGS.phyoZin.id,
      BOOKINGS.phyoHome.id,
    ]);
  });

  it('Scenario: a branch view drops a whole booking of another branch', () => {
    const rows = listRows([...FEED, BOOKINGS.zinB1Whole], { branchId: B3 });
    expect(rows.map((row) => row.id)).not.toContain(BOOKINGS.zinB1Whole.id);
  });

  it('Scenario: the Barber view keeps every branch and drops what is redacted — U Kyaw Zin 2 rows, Ko Zaw 1 row', () => {
    const own = listRows([BOOKINGS.zinB1Whole, BOOKINGS.phyoZin], { branchId: null });
    expect(own.map((row) => row.id)).toStrictEqual([BOOKINGS.zinB1Whole.id, BOOKINGS.phyoZin.id]);
    const zaw = listRows(
      [
        BOOKINGS.zinB1Whole,
        { ...BOOKINGS.zinB1Redacted, block_starts_at: '2026-10-05T13:00:00+06:30' },
      ],
      {
        branchId: null,
      },
    );
    expect(zaw).toHaveLength(1);
  });

  it('Scenario: equal starts are ordered by barber, then by id', () => {
    const a = { ...BOOKINGS.su, id: 'b', booked_employee_id: 'x' };
    const b = { ...BOOKINGS.su, id: 'a', booked_employee_id: 'x' };
    const c = { ...BOOKINGS.su, id: 'c', booked_employee_id: 'a' };
    expect(listRows([a, b, c], { branchId: B3 }).map((row) => row.id)).toStrictEqual([
      'c',
      'a',
      'b',
    ]);
  });
});

describe('add-booking-calendar-views · feedParams', () => {
  it('Scenario: the default Booked · Started · Completed does not ask for cancelled bookings', () => {
    expect(feedParams(DEFAULT_STATUSES)).toStrictEqual({ include_cancelled: false });
  });
  it('Scenario: choosing Cancelled sends include_cancelled=true', () => {
    expect(feedParams([BookingStatus.CANCELLED, ...DEFAULT_STATUSES])).toStrictEqual({
      include_cancelled: true,
    });
  });
});

describe('add-booking-calendar-views · applyFilters', () => {
  const shifts = [shift(CAL_PEOPLE.aung), shift(CAL_PEOPLE.min), shift(CAL_PEOPLE.zin)];
  const items = [...FEED, cancelled];
  const all = { barbers: [], statuses: [BookingStatus.CANCELLED, ...DEFAULT_STATUSES] } as const;

  it('Scenario: no barber chosen keeps every barber; the statuses narrow the bookings', () => {
    const shown = applyFilters({ shifts, items }, { barbers: [], statuses: DEFAULT_STATUSES });
    expect(shown.shifts).toHaveLength(3);
    expect(shown.items.map((item) => item.redacted || item.id)).not.toContain('cancelled');
  });

  it('Scenario: Cancelled added and Ko Min only — one shift, one booking (the 4:00 PM, cancelled)', () => {
    const shown = applyFilters({ shifts, items }, { ...all, barbers: [CAL_PEOPLE.min] });
    expect(shown.shifts.map((entry) => entry.employee_id)).toStrictEqual([CAL_PEOPLE.min]);
    expect(shown.items.map((item) => item.booked_employee_id)).toStrictEqual([CAL_PEOPLE.min]);
  });

  it('Scenario: a redacted item has no status and follows its barber only', () => {
    const shown = applyFilters(
      { shifts, items: [BOOKINGS.zinB1Redacted] },
      { barbers: [CAL_PEOPLE.zin], statuses: [BookingStatus.COMPLETED] },
    );
    expect(shown.items).toHaveLength(1);
    expect(
      applyFilters(
        { shifts, items: [BOOKINGS.zinB1Redacted] },
        { barbers: [CAL_PEOPLE.min], statuses: DEFAULT_STATUSES },
      ).items,
    ).toHaveLength(0);
  });
});
