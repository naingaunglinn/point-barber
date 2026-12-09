import { BookingStatus, ErrorCode } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { ProblemException } from '../../../common/http/problem.exception.js';
import type { SettingsReader } from '../../platform/index.js';
import { ManageCutoff } from './manage-cutoff.js';

// add-public-booking-manage task 2.1 (tests first — date-boundary rule, CG-TEST-03) — P3-RULE-10 · D-BKG-12 · owner #1 ·
// owner MG-A: `now < starts_at − cutoff`. BK-HLA = Ma Hla, Point 3.0, Ko Min, 05/Oct/2026 3:00 PM MMT. Every instant is
// written with its +06:30 offset, so the date boundaries are Myanmar's, not UTC's.
const cutoff = new ManageCutoff({} as SettingsReader);
const at = (iso: string) => new Date(iso);
const hla = { status: BookingStatus.BOOKED, starts_at: at('2026-10-05T15:00:00+06:30') };

const problem = (run: () => void): [number, string] => {
  try {
    run();
  } catch (error) {
    if (error instanceof ProblemException) return [error.status, error.code];
    throw error;
  }
  return [200, 'ok'];
};

describe('ManageCutoff.isOpen — BK-HLA at 3:00 PM with the 120-minute cutoff', () => {
  it.each([
    ['12:59:59 PM is one second before', '2026-10-05T12:59:59+06:30', true],
    ['12:59:59.999 PM is the last millisecond', '2026-10-05T12:59:59.999+06:30', true],
    ['1:00:00 PM is the deadline itself', '2026-10-05T13:00:00+06:30', false],
    ['1:00:01 PM is one second after', '2026-10-05T13:00:01+06:30', false],
    ['10:00 AM, the clock of the scenarios', '2026-10-05T10:00:00+06:30', true],
    ['after the start, 3:30 PM', '2026-10-05T15:30:00+06:30', false],
  ])('%s', (_name, now, open) => {
    expect(cutoff.isOpen(hla, at(now), 120)).toBe(open);
  });

  it('opens at 2:29 PM and closes at 2:30 PM with a 30-minute cutoff', () => {
    expect(cutoff.isOpen(hla, at('2026-10-05T14:29:00+06:30'), 30)).toBe(true);
    expect(cutoff.isOpen(hla, at('2026-10-05T14:30:00+06:30'), 30)).toBe(false);
  });

  it('is open until the start with a 0-minute cutoff, and closed at the start', () => {
    expect(cutoff.isOpen(hla, at('2026-10-05T14:59:59+06:30'), 0)).toBe(true);
    expect(cutoff.isOpen(hla, at('2026-10-05T15:00:00+06:30'), 0)).toBe(false);
  });

  it.each([
    ['STARTED', BookingStatus.STARTED],
    ['COMPLETED', BookingStatus.COMPLETED],
    ['CANCELLED', BookingStatus.CANCELLED],
  ])('is never open for a %s booking, however early', (_name, status) => {
    expect(cutoff.isOpen({ ...hla, status }, at('2026-10-05T10:00:00+06:30'), 120)).toBe(false);
  });
});

describe('ManageCutoff — the Myanmar date boundary', () => {
  // A 12:30 AM booking on 06/Oct with 120 minutes closes at 10:30 PM on 05/Oct: the deadline is on the previous date.
  const early = { status: BookingStatus.BOOKED, starts_at: at('2026-10-06T00:30:00+06:30') };

  it('puts the deadline of a 12:30 AM booking on the previous calendar date', () => {
    expect(cutoff.deadline(early.starts_at, 120).toISOString()).toBe(
      at('2026-10-05T22:30:00+06:30').toISOString(),
    );
  });

  it('is open at 10:29:59 PM and closed at 10:30:00 PM the evening before', () => {
    expect(cutoff.isOpen(early, at('2026-10-05T22:29:59+06:30'), 120)).toBe(true);
    expect(cutoff.isOpen(early, at('2026-10-05T22:30:00+06:30'), 120)).toBe(false);
  });

  it('is closed at 11:59:59 PM and at 12:00:00 AM, the next date, for a 12:30 AM booking', () => {
    expect(cutoff.isOpen(early, at('2026-10-05T23:59:59+06:30'), 120)).toBe(false);
    expect(cutoff.isOpen(early, at('2026-10-06T00:00:00+06:30'), 120)).toBe(false);
  });

  it('reads 11:59 PM and 12:00 AM of the booking by Myanmar time, not UTC', () => {
    // 11:30 PM MMT on 05/Oct is 17:00 UTC on 05/Oct; midnight MMT is 17:30 UTC — still the 5th in UTC.
    const late = { status: BookingStatus.BOOKED, starts_at: at('2026-10-05T23:30:00+06:30') };
    expect(late.starts_at.toISOString()).toBe('2026-10-05T17:00:00.000Z');
    expect(cutoff.isOpen(late, at('2026-10-05T21:29:59+06:30'), 120)).toBe(true);
    expect(cutoff.isOpen(late, at('2026-10-05T21:30:00+06:30'), 120)).toBe(false);
  });

  it('crosses a month boundary with the same arithmetic', () => {
    const first = { status: BookingStatus.BOOKED, starts_at: at('2026-11-01T01:00:00+06:30') };
    expect(cutoff.deadline(first.starts_at, 120).toISOString()).toBe(
      at('2026-10-31T23:00:00+06:30').toISOString(),
    );
  });
});

describe('ManageCutoff.assertOpen — the state comes first (P3-RULE-09)', () => {
  const noon = at('2026-10-05T12:00:00+06:30');
  const late = at('2026-10-05T14:00:00+06:30');

  it('passes a BOOKED booking before the deadline', () => {
    expect(problem(() => cutoff.assertOpen(hla, noon, 120))).toStrictEqual([200, 'ok']);
  });

  it('answers 422 change_cutoff_passed for a BOOKED booking at 1:00:00 PM and after', () => {
    expect(
      problem(() => cutoff.assertOpen(hla, at('2026-10-05T13:00:00+06:30'), 120)),
    ).toStrictEqual([422, ErrorCode.CHANGE_CUTOFF_PASSED]);
    expect(problem(() => cutoff.assertOpen(hla, late, 120))).toStrictEqual([
      422,
      ErrorCode.CHANGE_CUTOFF_PASSED,
    ]);
  });

  it('answers 409 invalid_transition, not 422, for a STARTED booking past its deadline', () => {
    const started = { ...hla, status: BookingStatus.STARTED };
    expect(problem(() => cutoff.assertOpen(started, late, 120))).toStrictEqual([
      409,
      ErrorCode.INVALID_TRANSITION,
    ]);
  });

  it('answers 409 invalid_transition for a CANCELLED booking before the deadline too', () => {
    const cancelled = { ...hla, status: BookingStatus.CANCELLED };
    expect(problem(() => cutoff.assertOpen(cancelled, noon, 120))).toStrictEqual([
      409,
      ErrorCode.INVALID_TRANSITION,
    ]);
  });
});
