import { describe, expect, it } from 'vitest';

import { ErrorCode } from '../constants/error-codes.js';
import { noshowStateSchema, snoozeResultSchema } from './noshow.js';

// add-booking-noshow task 2.1 (tests first) — `NoshowState` and `SnoozeResult` against the Part 3 OpenAPI, and the
// two error codes (P3.BKG.10 · D-BKG-17).
const ID = '0199b2a4-6c00-7000-8000-000000000001';
const state = {
  alarm_at: '2026-10-05T14:00:00+06:30',
  auto_cancel_at: '2026-10-05T14:40:00+06:30',
  snoozes_left: 4,
  next_alarm_at: null,
};

describe('noshowStateSchema (OpenAPI NoshowState)', () => {
  it('accepts BK-SU before any snooze: alarm 2:00 PM, auto-cancel 2:40 PM, 4 left, no next alarm', () => {
    expect(noshowStateSchema.safeParse(state).success).toBe(true);
  });

  it('accepts snoozes_left 0 to 4 and a next alarm instant, and refuses 5 and -1', () => {
    for (const left of [0, 1, 2, 3, 4]) {
      expect(noshowStateSchema.safeParse({ ...state, snoozes_left: left }).success).toBe(true);
    }
    expect(
      noshowStateSchema.safeParse({
        ...state,
        snoozes_left: 3,
        next_alarm_at: '2026-10-05T14:10:00+06:30',
      }).success,
    ).toBe(true);
    expect(noshowStateSchema.safeParse({ ...state, snoozes_left: 5 }).success).toBe(false);
    expect(noshowStateSchema.safeParse({ ...state, snoozes_left: -1 }).success).toBe(false);
  });

  it('refuses an unknown member and a missing required member', () => {
    expect(noshowStateSchema.safeParse({ ...state, customer_name: 'Ma Su' }).success).toBe(false);
    const { auto_cancel_at: _drop, ...without } = state;
    expect(noshowStateSchema.safeParse(without).success).toBe(false);
  });
});

describe('snoozeResultSchema (the 200 of POST /v1/bookings/{id}/noshow/snooze)', () => {
  const result = { booking_id: ID, snoozes_left: 3, next_alarm_at: '2026-10-05T14:10:00+06:30' };

  it('accepts the first snooze at 2:00 PM: 3 left, next alarm 2:10 PM', () => {
    expect(snoozeResultSchema.safeParse(result).success).toBe(true);
  });

  it('accepts 0 left with a null next alarm (the fourth snooze) and refuses 4 left', () => {
    expect(
      snoozeResultSchema.safeParse({ ...result, snoozes_left: 0, next_alarm_at: null }).success,
    ).toBe(true);
    expect(snoozeResultSchema.safeParse({ ...result, snoozes_left: 4 }).success).toBe(false);
  });

  it('refuses a booking id that is not a uuid and an instant without an offset', () => {
    expect(snoozeResultSchema.safeParse({ ...result, booking_id: 'x' }).success).toBe(false);
    expect(
      snoozeResultSchema.safeParse({ ...result, next_alarm_at: '2026-10-05T14:10:00' }).success,
    ).toBe(false);
  });
});

describe('the no-show error codes', () => {
  it('are noshow_too_early and snooze_limit, each also the language key error.<code>', () => {
    expect(ErrorCode.NOSHOW_TOO_EARLY).toBe('noshow_too_early');
    expect(ErrorCode.SNOOZE_LIMIT).toBe('snooze_limit');
  });
});
