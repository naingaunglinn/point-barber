import { describe, expect, it } from 'vitest';

import { assignedOn, crossBranchGap } from './shift-checks.js';

// add-schedule-roster tasks 3.4 · 3.6 (tests first, the pure half) — D-SCH-02: U Kyaw Zin's Monday
// 12/Oct/2026 has B1 09:00–13:00 and B3 14:00–18:00; the gap is `schedule.cross_branch_gap_minutes` = 60.
const B1 = '0199a3f2-0000-7000-8001-0000000000b1';
const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
const at = (time: string): Date => new Date(`2026-10-12T${time}:00+06:30`);
const span = (id: string, branch_id: string, from: string, to: string) => ({
  id,
  branch_id,
  starts_at: at(from),
  ends_at: at(to),
});
const MORNING_B1 = span('b1-am', B1, '09:00', '13:00');
const AFTERNOON_B3 = span('b3-pm', B3, '14:00', '18:00');

describe('add-schedule-roster · scheduling · A manual shift is checked like a pattern segment — the gap', () => {
  it('Scenario: Too little gap after another branch — B1 18:30–20:00 is 30 minutes after B3 ends 18:00', () => {
    expect(
      crossBranchGap(span('new', B1, '18:30', '20:00'), [MORNING_B1, AFTERNOON_B3], 60),
    ).toStrictEqual({ needed: 60, actual: 30, after_segment: 'b3-pm' });
  });

  it('Scenario: Exactly the gap — B1 19:00–21:00 is 60 minutes after, which is enough', () => {
    expect(
      crossBranchGap(span('new', B1, '19:00', '21:00'), [MORNING_B1, AFTERNOON_B3], 60),
    ).toBeNull();
  });

  it('measures the gap before a later shift at another branch too', () => {
    expect(crossBranchGap(span('new', B1, '12:00', '13:30'), [AFTERNOON_B3], 60)).toStrictEqual({
      needed: 60,
      actual: 30,
      after_segment: 'b3-pm',
    });
    expect(crossBranchGap(span('new', B1, '12:00', '13:00'), [AFTERNOON_B3], 60)).toBeNull();
  });

  it('shifts at the same branch may touch, and the edited shift is not its own neighbour', () => {
    expect(crossBranchGap(span('new', B3, '18:00', '20:00'), [AFTERNOON_B3], 60)).toBeNull();
    expect(crossBranchGap(span('b3-pm', B1, '14:00', '17:00'), [AFTERNOON_B3], 60)).toBeNull();
  });

  it('an overlapping shift at another branch is left to the EXCLUDE (409 shift_overlap)', () => {
    expect(crossBranchGap(span('new', B1, '17:00', '19:00'), [AFTERNOON_B3], 60)).toBeNull();
  });
});

describe('add-schedule-roster · scheduling · A manual shift is checked like a pattern segment — assignment', () => {
  const rows = [
    { branch_id: B3, effective_from: '2026-09-01', effective_to: '2026-09-30' },
    { branch_id: B1, effective_from: '2026-09-01', effective_to: null },
  ];

  it('needs an assignment of the branch effective on the date, both ends inclusive', () => {
    expect(assignedOn(rows, B3, '2026-09-30')).toBe(true);
    expect(assignedOn(rows, B3, '2026-10-01')).toBe(false);
    expect(assignedOn(rows, B1, '2026-10-07')).toBe(true);
    expect(assignedOn(rows, B1, '2026-08-31')).toBe(false);
  });
});
