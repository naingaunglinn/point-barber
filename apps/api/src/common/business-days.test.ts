import { describe, expect, it } from 'vitest';

import { businessDaysBetween } from './business-days.js';

describe('businessDaysBetween', () => {
  it('lists both ends and crosses a month', () => {
    expect(businessDaysBetween('2026-10-30', '2026-11-02')).toStrictEqual([
      '2026-10-30',
      '2026-10-31',
      '2026-11-01',
      '2026-11-02',
    ]);
  });

  it('is one date for one date and empty when to is before from', () => {
    expect(businessDaysBetween('2026-10-05', '2026-10-05')).toStrictEqual(['2026-10-05']);
    expect(businessDaysBetween('2026-10-06', '2026-10-05')).toStrictEqual([]);
  });
});
