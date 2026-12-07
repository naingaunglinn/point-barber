import { describe, expect, it } from 'vitest';

import { SUMMARIES } from '../../test/branch-fixtures';
import { assignmentOf } from '../../test/employee-fixtures';
import { activeBranchIds, isOpen, openFirst } from './assignments';

// add-employee-management task 10.3 — the branch assignments of an employee (D-EMP-01 · F-P1-04 · P1-RULE-11):
// open = no last day; active on a day = from its first day to its last day.
const TODAY = '2026-10-05';
const ID = (n: number) => `0199a3f2-0000-7000-800d-00000000000${n}`;

describe('branch assignments', () => {
  const ended = assignmentOf(SUMMARIES.B3, { id: ID(1), from: '2026-09-01', to: '2026-09-30' });
  const open = assignmentOf(SUMMARIES.B1, { id: ID(2) });
  const future = assignmentOf(SUMMARIES.B2, { id: ID(3), from: '2026-10-12' });
  const endsLater = assignmentOf(SUMMARIES.B2, { id: ID(4), from: '2026-09-01', to: '2026-10-31' });

  it('open means no last day', () => {
    expect([ended, open, endsLater].map(isOpen)).toStrictEqual([false, true, false]);
  });

  it('the active branches today: not an ended one, not one that starts later, one that ends later counts', () => {
    expect(activeBranchIds([ended, open, future, endsLater], TODAY)).toStrictEqual([
      SUMMARIES.B1.id,
      SUMMARIES.B2.id,
    ]);
    expect(activeBranchIds([ended], TODAY)).toStrictEqual([]);
    // The last day itself is still active.
    expect(activeBranchIds([ended], '2026-09-30')).toStrictEqual([SUMMARIES.B3.id]);
  });

  it('open assignments come first and each group keeps the order given', () => {
    const second = assignmentOf(SUMMARIES.B2, { id: ID(5) });
    expect(openFirst([ended, open, endsLater, second]).map((a) => a.id)).toStrictEqual([
      ID(2),
      ID(5),
      ID(1),
      ID(4),
    ]);
  });
});
