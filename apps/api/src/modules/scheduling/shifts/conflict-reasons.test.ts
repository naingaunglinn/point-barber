import { describe, expect, it } from 'vitest';

import { DAY_PORTION } from '../leave/leave-interval.rule.js';
import { type BookingFacts, conflictReasons } from './conflict-reasons.js';

// add-schedule-roster task 4.4 — the seven predicates of P2.SHF.07 as a table (design D5 · owners RS3 – RS5 ·
// D-LV-05): each alone, two at once, and the morning leave at 12:30 / 13:00. Monday 12/Oct/2026 at B3.
const at = (hhmm: string): number => Date.parse(`2026-10-12T${hhmm}:00+06:30`);
const shift = { starts_at: new Date(at('09:00')), ends_at: new Date(at('21:00')) };
const FINE: BookingFacts = {
  block: { start: at('11:00'), end: at('11:30') },
  date: '2026-10-12',
  shifts: [shift],
  leaves: [],
  closed: false,
  notEligible: false,
  assigned: true,
  active: true,
  serviceInactive: false,
};
const morning = {
  start_date: '2026-10-12',
  end_date: '2026-10-12',
  day_portion: DAY_PORTION.MORNING,
};

describe('add-schedule-roster · conflictReasons', () => {
  it.each([
    ['no_shift', { shifts: [] }],
    ['on_leave', { leaves: [{ ...morning, day_portion: DAY_PORTION.FULL }] }],
    ['branch_closed', { closed: true }],
    ['not_eligible', { notEligible: true }],
    ['not_assigned', { assigned: false }],
    ['employee_inactive', { active: false }],
    ['service_inactive', { serviceInactive: true }],
  ] as const)('%s alone', (reason, change) => {
    expect(conflictReasons({ ...FINE, ...change }, '13:00')).toStrictEqual([reason]);
  });

  it('nothing applies to a booking inside the shift', () => {
    expect(conflictReasons(FINE, '13:00')).toStrictEqual([]);
  });

  it('Scenario: Assignment ended — no_shift then not_assigned', () => {
    expect(conflictReasons({ ...FINE, shifts: [], assigned: false }, '13:00')).toStrictEqual([
      'no_shift',
      'not_assigned',
    ]);
  });

  it('two reasons keep the order of the list, whatever the facts say first', () => {
    expect(
      conflictReasons({ ...FINE, serviceInactive: true, closed: true }, '13:00'),
    ).toStrictEqual(['branch_closed', 'service_inactive']);
  });

  it('Scenario: A morning leave — the 12:30 block conflicts, the 13:00 block does not', () => {
    const leaves = [morning];
    const block = (start: string, end: string) => ({ start: at(start), end: at(end) });
    expect(
      conflictReasons({ ...FINE, leaves, block: block('12:30', '13:00') }, '13:00'),
    ).toStrictEqual(['on_leave']);
    expect(
      conflictReasons({ ...FINE, leaves, block: block('13:00', '13:30') }, '13:00'),
    ).toStrictEqual([]);
  });

  it('an afternoon leave starts at the cut-off', () => {
    const leaves = [{ ...morning, day_portion: DAY_PORTION.AFTERNOON }];
    expect(
      conflictReasons(
        { ...FINE, leaves, block: { start: at('12:30'), end: at('13:00') } },
        '13:00',
      ),
    ).toStrictEqual([]);
    expect(
      conflictReasons(
        { ...FINE, leaves, block: { start: at('13:00'), end: at('13:30') } },
        '13:00',
      ),
    ).toStrictEqual(['on_leave']);
  });
});
