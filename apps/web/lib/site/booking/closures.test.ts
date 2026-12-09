import { describe, expect, it } from 'vitest';

import { allWindowClosed } from './closures';

// FE-BK-02 — a branch card is disabled only when one closure covers every day of the 14-day window.
const now = new Date('2026-10-05T04:00:00Z'); // 10:30 on 05/Oct/2026 in Yangon
const closure = (start_date: string, end_date: string) => ({ start_date, end_date }) as never;

describe('allWindowClosed', () => {
  it('one closure over the whole window', () => {
    expect(allWindowClosed([closure('2026-10-01', '2026-10-31')], now)).toBe(true);
    expect(allWindowClosed([closure('2026-10-05', '2026-10-18')], now)).toBe(true);
  });
  it('a closure that stops a day short, or starts late, or none', () => {
    expect(allWindowClosed([closure('2026-10-05', '2026-10-17')], now)).toBe(false);
    expect(allWindowClosed([closure('2026-10-06', '2026-10-31')], now)).toBe(false);
    expect(allWindowClosed([], now)).toBe(false);
  });
  it('two closures that together cover the window do not disable the branch', () => {
    expect(
      allWindowClosed(
        [closure('2026-10-05', '2026-10-10'), closure('2026-10-11', '2026-10-31')],
        now,
      ),
    ).toBe(false);
  });
  it('uses the branch own window when it is given', () => {
    expect(allWindowClosed([closure('2026-10-05', '2026-10-11')], now, 7)).toBe(true);
  });
  it('counts the days in Myanmar Time: 23:30 UTC is already the next day in Yangon', () => {
    const lateUtc = new Date('2026-10-05T23:30:00Z'); // 06/Oct 06:00 in Yangon
    expect(allWindowClosed([closure('2026-10-06', '2026-10-19')], lateUtc)).toBe(true);
    expect(allWindowClosed([closure('2026-10-05', '2026-10-18')], lateUtc)).toBe(false);
  });
});
