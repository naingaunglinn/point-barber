import { describe, expect, it } from 'vitest';

import { datesOf, stepOf, weekOf, weekRange } from './week';

// add-booking-calendar-views task 1.2 (tests first) — the Monday – Sunday week of an MMT business date (D-PLT-15):
// 05/Oct/2026 is a Monday.

describe('add-booking-calendar-views · weekOf', () => {
  it('Scenario: Monday 05/Oct/2026 is the first day of its week — 05 – 11 Oct', () => {
    expect(weekOf('2026-10-05')).toStrictEqual([
      '2026-10-05',
      '2026-10-06',
      '2026-10-07',
      '2026-10-08',
      '2026-10-09',
      '2026-10-10',
      '2026-10-11',
    ]);
  });

  it('Scenario: Sunday 11/Oct/2026 is the last day of the same week', () => {
    expect(weekOf('2026-10-11')).toStrictEqual(weekOf('2026-10-05'));
  });

  it('Scenario: Monday 12/Oct/2026 starts the next week — 12 – 18 Oct', () => {
    const week = weekOf('2026-10-12');
    expect(week[0]).toBe('2026-10-12');
    expect(week[6]).toBe('2026-10-18');
    expect(week).toHaveLength(7);
  });

  it('Scenario: a Wednesday and a week across a month end', () => {
    expect(weekOf('2026-10-07')).toStrictEqual(weekOf('2026-10-05'));
    expect(weekRange('2026-10-29')).toStrictEqual({ from: '2026-10-26', to: '2026-11-01' });
  });

  it('Scenario: the range is the first and the last of the week — one request, 7 dates', () => {
    expect(weekRange('2026-10-05')).toStrictEqual({ from: '2026-10-05', to: '2026-10-11' });
  });
});

describe('add-booking-calendar-views · the dates of a view and the step', () => {
  it('Scenario: Day and List read one date, Week reads seven; Previous / Next move 1 or 7 days', () => {
    expect(datesOf('day', '2026-10-07')).toStrictEqual(['2026-10-07']);
    expect(datesOf('list', '2026-10-07')).toStrictEqual(['2026-10-07']);
    expect(datesOf('week', '2026-10-07')).toHaveLength(7);
    expect([stepOf('day'), stepOf('list'), stepOf('week')]).toStrictEqual([1, 1, 7]);
  });
});
