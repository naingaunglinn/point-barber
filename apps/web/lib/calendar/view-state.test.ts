import { describe, expect, it } from 'vitest';

import { employeeOf, paramsOf } from './view-state';

// add-booking-calendar-views tasks 1.2 – 1.3 and 2.1 (tests first) — which employee the Week and Barber views open on
// (owner CAL-2 ★) and the parameters of the one feed and one roster request of each view.

const PEOPLE = [
  { id: 'min', employee_code: 'E005' },
  { id: 'zin', employee_code: 'E001' },
  { id: 'aung', employee_code: 'E004' },
];
const B3 = 'b3';

describe('add-booking-calendar-views · employeeOf', () => {
  it('Scenario: the employee of the address, while the picker lists them', () => {
    expect(employeeOf('min', PEOPLE, 'aung')).toBe('min');
  });
  it('Scenario: an employee the picker does not list falls back to the caller, else the first by code', () => {
    expect(employeeOf('gone', PEOPLE, 'aung')).toBe('aung');
    expect(employeeOf('gone', PEOPLE, 'hnin')).toBe('zin');
    expect(employeeOf(null, PEOPLE, null)).toBe('zin');
  });
  it('Scenario: nobody listed, nobody chosen', () => {
    expect(employeeOf(null, [], 'aung')).toBeNull();
  });
});

describe('add-booking-calendar-views · paramsOf — one feed request and one roster request', () => {
  const base = { branchId: B3, date: '2026-10-07', includeCancelled: false } as const;

  it('Scenario: Ko Aung’s week — branch, employee and the 7 dates of 05 – 11 Oct', () => {
    expect(
      paramsOf({ ...base, view: 'week', barberView: false, employeeId: 'aung' }),
    ).toStrictEqual({
      branch_id: B3,
      employee_id: 'aung',
      from: '2026-10-05',
      to: '2026-10-11',
    });
  });

  it('Scenario: the Barber view reads the employee alone — no branch_id — for the day or the week', () => {
    expect(paramsOf({ ...base, view: 'day', barberView: true, employeeId: 'zin' })).toStrictEqual({
      employee_id: 'zin',
      from: '2026-10-07',
      to: '2026-10-07',
    });
    expect(paramsOf({ ...base, view: 'week', barberView: true, employeeId: 'zin' })).toStrictEqual({
      employee_id: 'zin',
      from: '2026-10-05',
      to: '2026-10-11',
    });
  });

  it('Scenario: Day and List read the branch for the one date; Cancelled adds include_cancelled', () => {
    for (const view of ['day', 'list'] as const) {
      expect(paramsOf({ ...base, view, barberView: false, employeeId: null })).toStrictEqual({
        branch_id: B3,
        from: '2026-10-07',
        to: '2026-10-07',
      });
    }
    expect(
      paramsOf({
        ...base,
        view: 'day',
        barberView: false,
        employeeId: null,
        includeCancelled: true,
      }),
    ).toMatchObject({ include_cancelled: true });
  });

  it('Scenario: a Week or Barber view with no employee yet reads nothing', () => {
    expect(paramsOf({ ...base, view: 'week', barberView: false, employeeId: null })).toBeNull();
    expect(paramsOf({ ...base, view: 'day', barberView: true, employeeId: null })).toBeNull();
  });
});
