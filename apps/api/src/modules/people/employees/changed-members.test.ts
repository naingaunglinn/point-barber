import { describe, expect, it } from 'vitest';

import type { EmployeeRow } from '../repositories/employee-write.repository.js';
import { changedMembers, sameMillisecond } from './changed-members.js';

// add-employee-management task 4.1 — what "changed" means for an update (P1.EMP.04 · design D4): member
// by member, after normalisation; a member not sent never counts (API-SHAPE-04 · API-IDEM-01).
const STORED: EmployeeRow = {
  id: 'e4',
  employee_code: 'E004',
  name_mm: 'ကိုအောင်',
  name_en: 'Ko Aung',
  phone: '09 7800 0004',
  join_date: '2026-09-01',
  internal_notes: null,
  public_profile: false,
  public_specialty_mm: null,
  public_specialty_en: 'Fade',
  public_rating: 4.5,
  show_own_earnings: null,
  updated_at: new Date('2026-10-05T03:00:00.123Z'),
};

describe('changedMembers(stored, body)', () => {
  it('is empty for an empty body', () => {
    expect(changedMembers(STORED, {})).toEqual([]);
  });

  it('is empty when every sent value equals the stored one', () => {
    expect(
      changedMembers(STORED, {
        phone: '09 7800 0004',
        join_date: '2026-09-01',
        public_rating: 4.5,
        public_specialty_mm: null,
        show_own_earnings: null,
      }),
    ).toEqual([]);
  });

  it('reports only the members that differ, with the value before and after', () => {
    expect(
      changedMembers(STORED, { phone: '09 1', name_en: 'Ko Aung', internal_notes: 'x' }),
    ).toEqual([
      { member: 'phone', before: '09 7800 0004', after: '09 1' },
      { member: 'internal_notes', before: null, after: 'x' },
    ]);
  });

  it('treats null as a value: it clears a stored member and is no change on a null one', () => {
    expect(changedMembers(STORED, { name_en: null, internal_notes: null })).toEqual([
      { member: 'name_en', before: 'Ko Aung', after: null },
    ]);
  });

  it('compares booleans, the rating and the date as values', () => {
    expect(
      changedMembers(STORED, {
        public_profile: true,
        show_own_earnings: false,
        public_rating: 5,
        join_date: '2026-09-02',
      }).map((change) => change.member),
    ).toEqual(['join_date', 'public_profile', 'public_rating', 'show_own_earnings']);
  });

  it('names the members in the order of the update schema', () => {
    expect(
      changedMembers(STORED, { show_own_earnings: true, employee_code: 'E040', name_mm: 'x' }).map(
        (change) => change.member,
      ),
    ).toEqual(['employee_code', 'name_mm', 'show_own_earnings']);
  });
});

describe('sameMillisecond(stored, expected)', () => {
  it('matches to the millisecond, not the second and not a later millisecond', () => {
    const stored = new Date('2026-10-05T09:30:00.123+06:30');
    expect(sameMillisecond(stored, '2026-10-05T09:30:00.123+06:30')).toBe(true);
    expect(sameMillisecond(stored, '2026-10-05T09:30:00.124+06:30')).toBe(false);
    expect(sameMillisecond(stored, '2026-10-05T09:30:00+06:30')).toBe(false);
    expect(sameMillisecond(stored, '2026-10-05T03:00:00.123Z')).toBe(true);
  });
});
