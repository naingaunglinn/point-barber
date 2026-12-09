import { describe, expect, it } from 'vitest';

import { LEAVE_DAY_SPAN, LEAVE_LANES, leaveDay } from './leave-day.js';

const today = new Date('2026-12-09T00:00:00Z');
const daysAhead = (iso: string): number =>
  Math.round((Date.parse(`${iso}T00:00:00Z`) - today.getTime()) / 86_400_000);

describe('leaveDay', () => {
  it('never gives the same day twice, over a whole lane', () => {
    const days = Array.from({ length: LEAVE_DAY_SPAN }, () => leaveDay(0, 5, today));
    expect(new Set(days).size).toBe(LEAVE_DAY_SPAN);
  });

  it('keeps each worker and spec file in its own band, so two lanes never meet', () => {
    const bands = new Map<string, number[]>();
    for (const [lane, worker] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ] as const) {
      bands.set(
        `${String(lane)}/${String(worker)}`,
        Array.from({ length: 20 }, () => daysAhead(leaveDay(lane, worker + 10, today))),
      );
    }
    const first = [...bands.values()].map((days) =>
      Math.floor((Math.min(...days) - 60) / LEAVE_DAY_SPAN),
    );
    const last = [...bands.values()].map((days) =>
      Math.floor((Math.max(...days) - 60) / LEAVE_DAY_SPAN),
    );
    expect(first).toStrictEqual(last);
    expect(new Set(first).size).toBe(LEAVE_LANES * 2);
  });

  it('is at least 60 days ahead and refuses an unknown lane or a used-up lane', () => {
    expect(daysAhead(leaveDay(1, 20, today))).toBeGreaterThanOrEqual(60);
    expect(() => leaveDay(2, 0, today)).toThrow('lane 2');
    for (let used = 0; used < LEAVE_DAY_SPAN - 1; used += 1) leaveDay(0, 30, today);
    leaveDay(0, 30, today);
    expect(() => leaveDay(0, 30, today)).toThrow('used up');
  });
});
