import { describe, expect, it } from 'vitest';

import { NextFree } from './next-free.js';

// add-staff-booking task 2.4 — spec "A staff booking starts on a slot the availability function offers" (owner SB2 ★ ·
// P3-RULE-04 #6 · AD-CAL-05): Ko Aung has BK-SU 2:00 – 2:30 PM on 05/Oct/2026 and is asked for 2:15 PM.
const at = (time: string) => `2026-10-05T${time}:00+06:30`;

// The starts the function offers Ko Aung that day after 10:00 AM: a 30-minute haircut cannot start 1:45 PM,
// 2:00 PM or 2:15 PM (BK-SU is there until 2:30 PM).
const OFFERED = [
  '13:00',
  '13:15',
  '13:30',
  '14:30',
  '14:45',
  '15:00',
  '15:15',
  '15:30',
].map(at);

describe('NextFree.nearest', () => {
  it('Scenario: Taken, with the nearest free times — 2:15 PM gives 1:30, 2:30 and 2:45 PM', () => {
    expect(NextFree.nearest(OFFERED, at('14:15'), 3)).toStrictEqual([
      at('13:30'),
      at('14:30'),
      at('14:45'),
    ]);
  });

  it('a tie takes the earlier: 3:00 PM and 1:30 PM are both 45 minutes away, 1:30 PM wins', () => {
    const result = NextFree.nearest(OFFERED, at('14:15'), 3);
    expect(result).toContain(at('13:30'));
    expect(result).not.toContain(at('15:00'));
    // The pair alone: the tie is decided for the earlier one.
    expect(NextFree.nearest([at('13:30'), at('15:00')], at('14:15'), 1)).toStrictEqual([
      at('13:30'),
    ]);
  });

  it('is in time order whatever the order it was given', () => {
    const shuffled = [at('14:45'), at('13:30'), at('14:30'), at('15:00')];
    expect(NextFree.nearest(shuffled, at('14:15'), 3)).toStrictEqual([
      at('13:30'),
      at('14:30'),
      at('14:45'),
    ]);
  });

  it('gives fewer than three when the day has fewer', () => {
    expect(NextFree.nearest([at('16:00'), at('15:00')], at('14:15'), 3)).toStrictEqual([
      at('15:00'),
      at('16:00'),
    ]);
    expect(NextFree.nearest([at('16:00')], at('14:15'), 3)).toStrictEqual([at('16:00')]);
  });

  it('gives none when nothing is offered', () => {
    expect(NextFree.nearest([], at('14:15'), 3)).toStrictEqual([]);
  });

  it('compares instants, not text: an offer written in UTC counts at its Myanmar time', () => {
    // 2026-10-05T08:00:00Z is 2:30 PM Myanmar time.
    expect(NextFree.nearest(['2026-10-05T08:00:00Z', at('18:00')], at('14:15'), 1)).toStrictEqual([
      '2026-10-05T08:00:00Z',
    ]);
  });

  it('keeps an offer equal to the requested time (the caller never passes one)', () => {
    expect(NextFree.nearest(OFFERED, at('14:30'), 1)).toStrictEqual([at('14:30')]);
  });
});
