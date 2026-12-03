import { describe, expect, it } from 'vitest';

import { LEAVE_LOOKBACK_DAYS, leaveEarliestStart, leaveStartRule } from './leaves.js';

// add-leave-requests task 3.2 — the 7-day look-back of "A leave starts at most 7 days before today" (P2.LV.03 ·
// P2.LV.05 · D-PLT-15 · LR3 · design D8): a pure rule over Myanmar calendar dates.

describe('add-leave-requests · leave · leaveStartRule (task 3.2)', () => {
  it('the bound is today − 7 days: 05/Oct → 28/Sep, 06/Oct → 29/Sep, across a month end', () => {
    expect(LEAVE_LOOKBACK_DAYS).toBe(7);
    expect(leaveEarliestStart('2026-10-05')).toBe('2026-09-28');
    expect(leaveEarliestStart('2026-10-06')).toBe('2026-09-29');
    expect(leaveEarliestStart('2026-03-03')).toBe('2026-02-24');
  });

  it('Scenario: seven days back passes, eight days back → too_small with the minimum', () => {
    expect(leaveStartRule('2026-09-28', '2026-09-28')).toBeNull();
    expect(leaveStartRule('2026-10-08', '2026-09-28')).toBeNull();
    expect(leaveStartRule('2026-09-27', '2026-09-28')).toStrictEqual({
      field: 'start_date',
      code: 'too_small',
      params: { minimum: '2026-09-28' },
    });
  });

  it('Scenario: midnight moves the bound — 28/Sep passes on 05/Oct and fails on 06/Oct', () => {
    expect(leaveStartRule('2026-09-28', leaveEarliestStart('2026-10-05'))).toBeNull();
    expect(leaveStartRule('2026-09-28', leaveEarliestStart('2026-10-06'))).toStrictEqual({
      field: 'start_date',
      code: 'too_small',
      params: { minimum: '2026-09-29' },
    });
  });

  it('an earliestStart given by a caller (P5.EXC.02) is the bound as it is', () => {
    expect(leaveStartRule('2026-09-30', '2026-10-01')?.params).toStrictEqual({
      minimum: '2026-10-01',
    });
  });

  it('no upper bound applies', () => {
    expect(leaveStartRule('2027-12-31', '2026-09-28')).toBeNull();
  });
});
