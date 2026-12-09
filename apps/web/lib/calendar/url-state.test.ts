import { describe, expect, it } from 'vitest';

import { BookingStatus } from '@point/shared';

import { DEFAULT_STATUSES, calendarUrl, parseCalendarUrl } from './url-state';

// add-booking-calendar task 4.1 and add-booking-calendar-views task 1.5 (tests first) — the branch, the date, the
// view, the employee, the Barber view and the filters live in the address (AD-STATE-04 · AD-NAV-03 · AD-LIST-01);
// a default is left out.

const parse = (query: string) => parseCalendarUrl(new URLSearchParams(query));
const DAY = {
  view: 'day',
  employee: null,
  barberView: false,
  barbers: [],
  status: DEFAULT_STATUSES,
} as const;
const KO_AUNG = '0199a3f2-0000-7000-8003-00000000e004';
const KO_MIN = '0199a3f2-0000-7000-8003-00000000e005';

describe('add-booking-calendar · the calendar address', () => {
  it('reads the branch and a real date', () => {
    expect(parse('branch=b3&date=2026-10-05')).toStrictEqual({
      branch: 'b3',
      date: '2026-10-05',
      ...DAY,
    });
  });

  it('no branch, an empty branch, no date, or a date that is not one, read as absent', () => {
    expect(parse('')).toStrictEqual({ branch: null, date: null, ...DAY });
    expect(parse('branch=&date=05/Oct/2026')).toStrictEqual({ branch: null, date: null, ...DAY });
    expect(parse('date=2026-02-30')).toStrictEqual({ branch: null, date: null, ...DAY });
    expect(parse('date=2026-13-01')).toStrictEqual({ branch: null, date: null, ...DAY });
  });

  it('writes the branch, then the date; reading it back gives the same state', () => {
    const url = calendarUrl({ branch: 'b3', date: '2026-10-05' });
    expect(url).toBe('/calendar?branch=b3&date=2026-10-05');
    expect(parse(url.split('?')[1] ?? '')).toStrictEqual({
      branch: 'b3',
      date: '2026-10-05',
      ...DAY,
    });
  });
});

describe('add-booking-calendar-views · the view, the employee and the filters in the address', () => {
  it('Scenario: Ma Hnin keeps Ko Aung’s week — view=week and employee beside branch and date', () => {
    const url = calendarUrl({
      branch: 'b3',
      date: '2026-10-05',
      view: 'week',
      employee: KO_AUNG,
    });
    expect(url).toBe(`/calendar?branch=b3&date=2026-10-05&view=week&employee=${KO_AUNG}`);
    expect(parse(url.split('?')[1] ?? '')).toStrictEqual({
      branch: 'b3',
      date: '2026-10-05',
      view: 'week',
      employee: KO_AUNG,
      barberView: false,
      barbers: [],
      status: DEFAULT_STATUSES,
    });
  });

  it('Scenario: the Barber view is scope=all', () => {
    const url = calendarUrl({
      branch: 'b3',
      date: '2026-10-05',
      employee: KO_AUNG,
      barberView: true,
    });
    expect(url).toBe(`/calendar?branch=b3&date=2026-10-05&employee=${KO_AUNG}&scope=all`);
    expect(parse(url.split('?')[1] ?? '').barberView).toBe(true);
  });

  it('Scenario: Ko Min only and Cancelled added round-trip; the comma stays a comma', () => {
    const state = {
      branch: 'b3',
      date: '2026-10-05',
      view: 'list',
      barbers: [KO_MIN, KO_AUNG],
      status: [BookingStatus.CANCELLED, ...DEFAULT_STATUSES],
    } as const;
    const url = calendarUrl(state);
    expect(url).toBe(
      `/calendar?branch=b3&date=2026-10-05&view=list&barbers=${KO_MIN},${KO_AUNG}&status=0,1,2,3`,
    );
    expect(parse(url.split('?')[1] ?? '')).toMatchObject({
      view: 'list',
      barbers: [KO_MIN, KO_AUNG],
      status: [0, 1, 2, 3],
    });
  });

  it('Scenario: the defaults are left out — Day, no employee, every barber, Booked · Started · Completed', () => {
    expect(
      calendarUrl({
        branch: 'b3',
        date: '2026-10-05',
        view: 'day',
        employee: null,
        barberView: false,
        barbers: [],
        status: [BookingStatus.COMPLETED, BookingStatus.BOOKED, BookingStatus.STARTED],
      }),
    ).toBe('/calendar?branch=b3&date=2026-10-05');
  });

  it('Scenario: an unknown view, an unknown status and a repeated barber read as the defaults and once', () => {
    expect(parse('view=month').view).toBe('day');
    expect(parse('status=9,x').status).toStrictEqual(DEFAULT_STATUSES);
    expect(parse('status=').status).toStrictEqual(DEFAULT_STATUSES);
    expect(parse('status=3,0,0').status).toStrictEqual([0, 3]);
    expect(parse('barbers=a,a,,b').barbers).toStrictEqual(['a', 'b']);
    expect(parse('employee=').employee).toBeNull();
    expect(parse('scope=other').barberView).toBe(false);
  });
});
