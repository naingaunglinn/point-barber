import { describe, expect, it } from 'vitest';

import { ShiftDateWindow } from './shift-date-window.js';

// add-schedule-roster task 3.1 — owners RS1 · RS2 · D-PLT-15: on Monday 05/Oct/2026 with
// `booking.advance_window_days` = 14, the create window is 28/Sep … 26/Oct, the reset window 05/Oct … 26/Oct,
// an update or archive refuses only a shift before 28/Sep.
const TODAY = '2026-10-05';
const WINDOW = 14;
const check = (kind: 'create' | 'update' | 'reset', date: string) =>
  ShiftDateWindow.check(kind, date, TODAY, WINDOW);

describe('add-schedule-roster · scheduling · Single-day writes stay inside the shift date window', () => {
  it('Scenario: Seven days back — create 28/Sep is allowed, 27/Sep is refused with the window', () => {
    expect(check('create', '2026-09-28')).toBeNull();
    expect(check('create', '2026-09-27')).toStrictEqual({ from: '2026-09-28', to: '2026-10-26' });
  });

  it('Scenario: The last date ahead — create 26/Oct is allowed (05 + 14 + 7), 27/Oct is refused', () => {
    expect(check('create', '2026-10-26')).toBeNull();
    expect(check('create', '2026-10-27')).toStrictEqual({ from: '2026-09-28', to: '2026-10-26' });
  });

  it('Scenario: Editing an old shift — update and archive refuse before 28/Sep only', () => {
    expect(check('update', '2026-09-26')).toStrictEqual({ from: '2026-09-28', to: '2026-10-26' });
    expect(check('update', '2026-09-28')).toBeNull();
    expect(check('update', '2026-12-31')).toBeNull();
  });

  it('Scenario: Resetting yesterday — reset 04/Oct is refused with from = today, 05/Oct is allowed', () => {
    expect(check('reset', '2026-10-04')).toStrictEqual({ from: '2026-10-05', to: '2026-10-26' });
    expect(check('reset', '2026-10-05')).toBeNull();
    expect(check('reset', '2026-10-26')).toBeNull();
    expect(check('reset', '2026-10-27')).toStrictEqual({ from: '2026-10-05', to: '2026-10-26' });
  });

  it('follows the setting: a window of 30 days moves the last date to 11/Nov', () => {
    expect(ShiftDateWindow.check('create', '2026-11-11', TODAY, 30)).toBeNull();
    expect(ShiftDateWindow.check('create', '2026-11-12', TODAY, 30)).not.toBeNull();
  });
});
