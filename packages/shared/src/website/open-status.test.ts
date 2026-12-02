import { describe, expect, it } from 'vitest';

import type { PublicClosure, PublicHoursRow } from '../schemas/public-site.js';
import { openStatus } from './open-status.js';

// add-public-website-pages task 5.1 — spec "\"Open now\" is computed in the browser …" (FE-BR-02 · PS6 ★).
// Fixture: B3 9:00 AM – 9:00 PM every day, Monday 05/Oct/2026 (+06:30).
const week = (patch: Partial<Record<number, Partial<PublicHoursRow>>> = {}): PublicHoursRow[] =>
  [1, 2, 3, 4, 5, 6, 7].map((day) => ({
    day_of_week: day,
    is_closed: false,
    opens_at: '09:00',
    closes_at: '21:00',
    ...patch[day],
  }));
const closure = (
  start: string,
  end: string,
  en: string | null = 'Closed (test)',
): PublicClosure => ({
  start_date: start,
  end_date: end,
  notice_mm: 'ပိတ်ရက် (စမ်းသပ်)',
  notice_en: en,
});
const at = (time: string, day = '2026-10-05') => `${day}T${time}:00+06:30`;

describe('openStatus', () => {
  it.each([
    ['8:30 AM — before opening', '08:30', { kind: 'closed', opensAt: '09:00', opensDay: 'today' }],
    [
      '8:59 AM — the last minute closed',
      '08:59',
      { kind: 'closed', opensAt: '09:00', opensDay: 'today' },
    ],
    ['9:00 AM — opening minute', '09:00', { kind: 'open', closesAt: '21:00' }],
    ['10:00 AM', '10:00', { kind: 'open', closesAt: '21:00' }],
    ['8:59 PM — the last minute open', '20:59', { kind: 'open', closesAt: '21:00' }],
    [
      '9:00 PM — closing minute',
      '21:00',
      { kind: 'closed', opensAt: '09:00', opensDay: 'tomorrow' },
    ],
  ])('%s', (_name, time, expected) => {
    expect(openStatus({ hours: week(), closures: [], now: at(time) })).toEqual(expected);
  });

  it('reads Myanmar Time whatever the instant is written in (a device in UTC at 03:30Z = 10:00 MMT)', () => {
    const status = openStatus({ hours: week(), closures: [], now: '2026-10-05T03:30:00Z' });
    expect(status).toEqual({ kind: 'open', closesAt: '21:00' });
  });

  it('a closed weekday says when it opens next, by name when it is not tomorrow', () => {
    const hours = week({ 1: { is_closed: true, opens_at: null, closes_at: null } });
    expect(openStatus({ hours, closures: [], now: at('10:00') })).toEqual({
      kind: 'closed',
      opensAt: '09:00',
      opensDay: 'tomorrow',
    });
    const closedTwoDays = week({
      1: { is_closed: true, opens_at: null, closes_at: null },
      2: { is_closed: true, opens_at: null, closes_at: null },
    });
    expect(openStatus({ hours: closedTwoDays, closures: [], now: at('10:00') })).toEqual({
      kind: 'closed',
      opensAt: '09:00',
      opensDay: 3,
    });
  });

  it('a closure day reads closed today with the notice', () => {
    const status = openStatus({
      hours: week(),
      closures: [closure('2026-10-12', '2026-10-13')],
      now: at('11:00', '2026-10-12'),
    });
    expect(status).toEqual({
      kind: 'closed_today',
      notice: { mm: 'ပိတ်ရက် (စမ်းသပ်)', en: 'Closed (test)' },
    });
  });

  it('the next opening skips the days of a closure', () => {
    const status = openStatus({
      hours: week(),
      closures: [closure('2026-10-06', '2026-10-07')],
      now: at('21:30'),
    });
    expect(status).toEqual({ kind: 'closed', opensAt: '09:00', opensDay: 3 });
  });

  it('a branch without hours has no status', () => {
    expect(openStatus({ hours: [], closures: [], now: at('10:00') })).toEqual({ kind: 'unknown' });
  });

  it('a branch closed every day says closed with no opening', () => {
    const hours = week().map((row) => ({
      ...row,
      is_closed: true,
      opens_at: null,
      closes_at: null,
    }));
    expect(openStatus({ hours, closures: [], now: at('10:00') })).toEqual({ kind: 'closed' });
  });
});
