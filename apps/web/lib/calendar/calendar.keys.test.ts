import { describe, expect, it } from 'vitest';

import { calendarKeys } from './calendar.keys';

// add-booking-calendar task 3.1 (tests first) — the keys of design D4: one root, the parameters in a fixed shape.

describe('add-booking-calendar · calendarKeys', () => {
  it('the root is [calendar] and every feed and roster key lives under it', () => {
    expect(calendarKeys.all).toStrictEqual(['calendar']);
    const params = { branch_id: 'b3', from: '2026-10-05', to: '2026-10-05' };
    expect(calendarKeys.bookings(params).slice(0, 2)).toStrictEqual(['calendar', 'bookings']);
    expect(calendarKeys.roster(params).slice(0, 2)).toStrictEqual(['calendar', 'roster']);
  });

  it('include_cancelled is always in the key, false when absent', () => {
    const base = { branch_id: 'b3', from: '2026-10-05', to: '2026-10-05' };
    expect(calendarKeys.bookings(base)).toStrictEqual([
      'calendar',
      'bookings',
      { branch_id: 'b3', from: '2026-10-05', to: '2026-10-05', include_cancelled: false },
    ]);
    expect(calendarKeys.bookings({ ...base, include_cancelled: false })).toStrictEqual(
      calendarKeys.bookings(base),
    );
    expect(calendarKeys.bookings({ ...base, include_cancelled: true })).not.toStrictEqual(
      calendarKeys.bookings(base),
    );
  });

  it('a branch view and a barber view are different keys; the same parameters give the same key', () => {
    const day = { from: '2026-10-05', to: '2026-10-05' };
    expect(calendarKeys.bookings({ ...day, branch_id: 'b3' })).not.toStrictEqual(
      calendarKeys.bookings({ ...day, employee_id: 'e4' }),
    );
    expect(calendarKeys.roster({ ...day, branch_id: 'b3', employee_id: 'e4' })).toStrictEqual(
      calendarKeys.roster({ employee_id: 'e4', branch_id: 'b3', ...day }),
    );
  });

  it('the names of the columns are an employees read keyed by branch and date', () => {
    expect(calendarKeys.names({ branch_id: 'b3', date: '2026-10-05' })).toStrictEqual([
      'employees',
      'pickable',
      { branch_id: 'b3', date: '2026-10-05' },
    ]);
  });
});
