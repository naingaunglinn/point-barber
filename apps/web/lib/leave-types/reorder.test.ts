import { describe, expect, it } from 'vitest';

import { LeaveTypeStatus } from '@point/shared';

import { TYPES } from '../../test/leave-type-fixtures';
import { sortChanges } from './reorder';

// add-leave-types task 3.3 — the diff of design D9: `[3,1,2]` → three requests, `[2,1,3]` → two.
const { paid, sick, unpaid } = TYPES;
const live = [paid, sick, unpaid];

describe('add-leave-types · the reorder diff', () => {
  it('Unpaid leave to the top: three requests numbered 1, 2, 3', () => {
    expect(sortChanges(live, [unpaid.id, paid.id, sick.id])).toStrictEqual([
      { id: unpaid.id, sort_order: 1, expected_updated_at: unpaid.updated_at },
      { id: paid.id, sort_order: 2, expected_updated_at: paid.updated_at },
      { id: sick.id, sort_order: 3, expected_updated_at: sick.updated_at },
    ]);
  });

  it('Sick leave up once: two requests, Unpaid leave keeps 3', () => {
    expect(sortChanges(live, [sick.id, paid.id, unpaid.id])).toStrictEqual([
      { id: sick.id, sort_order: 1, expected_updated_at: sick.updated_at },
      { id: paid.id, sort_order: 2, expected_updated_at: paid.updated_at },
    ]);
  });

  it('the same order sends nothing', () => {
    expect(sortChanges(live, [paid.id, sick.id, unpaid.id])).toStrictEqual([]);
  });

  it('a stored gap is closed: 1, 2, 5 becomes 1, 2, 3 with one request', () => {
    const gap = { ...unpaid, sort_order: 5 };
    expect(sortChanges([paid, sick, gap], [paid.id, sick.id, gap.id])).toStrictEqual([
      { id: gap.id, sort_order: 3, expected_updated_at: gap.updated_at },
    ]);
  });

  it('a hidden Inactive row keeps its place while the shown rows swap theirs', () => {
    const off = { ...sick, status: LeaveTypeStatus.INACTIVE };
    // shown: Paid, Unpaid (Sick leave is hidden between them); Unpaid moves above Paid.
    expect(sortChanges([paid, off, unpaid], [unpaid.id, paid.id])).toStrictEqual([
      { id: unpaid.id, sort_order: 1, expected_updated_at: unpaid.updated_at },
      { id: paid.id, sort_order: 3, expected_updated_at: paid.updated_at },
    ]);
  });
});
