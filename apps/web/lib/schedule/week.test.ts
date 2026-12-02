import { describe, expect, it } from 'vitest';

import { mondayOf, weekDates, weekOfAddress } from './week';

describe('add-schedule-roster · week (Monday first)', () => {
  it('05/Oct/2026 is a Monday; 11/Oct belongs to the same week', () => {
    expect(mondayOf('2026-10-05')).toBe('2026-10-05');
    expect(mondayOf('2026-10-11')).toBe('2026-10-05');
    expect(mondayOf('2026-10-12')).toBe('2026-10-12');
  });

  it('seven dates from the Monday', () => {
    expect(weekDates('2026-10-05')).toStrictEqual([
      '2026-10-05',
      '2026-10-06',
      '2026-10-07',
      '2026-10-08',
      '2026-10-09',
      '2026-10-10',
      '2026-10-11',
    ]);
  });

  it('the address week is moved to its Monday; a malformed one is ignored', () => {
    expect(weekOfAddress('2026-10-08')).toBe('2026-10-05');
    expect(weekOfAddress('soon')).toBeNull();
    expect(weekOfAddress(null)).toBeNull();
  });
});
