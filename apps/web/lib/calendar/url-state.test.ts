import { describe, expect, it } from 'vitest';

import { calendarUrl, parseCalendarUrl } from './url-state';

// add-booking-calendar task 4.1 (tests first) — the branch and the date live in the address (AD-STATE-04).

const parse = (query: string) => parseCalendarUrl(new URLSearchParams(query));

describe('add-booking-calendar · the calendar address', () => {
  it('reads the branch and a real date', () => {
    expect(parse('branch=b3&date=2026-10-05')).toStrictEqual({ branch: 'b3', date: '2026-10-05' });
  });

  it('no branch, an empty branch, no date, or a date that is not one, read as absent', () => {
    expect(parse('')).toStrictEqual({ branch: null, date: null });
    expect(parse('branch=&date=05/Oct/2026')).toStrictEqual({ branch: null, date: null });
    expect(parse('date=2026-02-30')).toStrictEqual({ branch: null, date: null });
    expect(parse('date=2026-13-01')).toStrictEqual({ branch: null, date: null });
  });

  it('writes the branch, then the date; reading it back gives the same state', () => {
    const url = calendarUrl({ branch: 'b3', date: '2026-10-05' });
    expect(url).toBe('/calendar?branch=b3&date=2026-10-05');
    expect(parse(url.split('?')[1] ?? '')).toStrictEqual({ branch: 'b3', date: '2026-10-05' });
  });
});
