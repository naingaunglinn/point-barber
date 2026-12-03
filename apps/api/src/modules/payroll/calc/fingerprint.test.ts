import { describe, expect, it } from 'vitest';

import {
  FINGERPRINT_GROUPS,
  type FingerprintInputs,
  canonicalJson,
  changedGroups,
  fingerprint,
} from './fingerprint.js';

// add-payroll-runs task 1.10 — "A run turns stale…": ten digests, canonical, id-ordered.

const base = (): FingerprintInputs => ({
  sales: [
    { id: 'b', amount: 10_000n, description: 'Haircut' },
    { id: 'a', amount: 5_000n, description: 'Shave' },
  ],
  refunds: [],
  attendance: [{ id: 'x1', minutes: 12 }],
  leaves: [],
  shifts: [{ id: 's1', date: '2026-09-01' }],
  salaries: [{ id: 'sal1', basic: 300_000n }],
  assignments: [{ id: 'as1', plan: 'p1' }],
  receivables: [],
  settings: { 'payroll.late_grace_minutes': 10, 'payroll.late_to_absent_count': 3 },
  runs: ['run-aug'],
});

describe('fingerprint (task 1.10)', () => {
  it('has the ten groups in the order of the spec', () => {
    expect(FINGERPRINT_GROUPS).toStrictEqual([
      'sales',
      'refunds',
      'attendance',
      'leaves',
      'shifts',
      'salaries',
      'assignments',
      'receivables',
      'settings',
      'runs',
    ]);
    expect(Object.keys(fingerprint(base()))).toStrictEqual([...FINGERPRINT_GROUPS]);
  });

  it('the same input gives the same 64-character digests', () => {
    const first = fingerprint(base());
    expect(fingerprint(base())).toStrictEqual(first);
    for (const digest of Object.values(first)) expect(digest).toMatch(/^[0-9a-f]{64}$/);
  });

  it('row order and key order do not matter', () => {
    const shuffled: FingerprintInputs = {
      ...base(),
      sales: [
        { description: 'Shave', amount: 5_000n, id: 'a' },
        { description: 'Haircut', amount: 10_000n, id: 'b' },
      ],
      settings: { 'payroll.late_to_absent_count': 3, 'payroll.late_grace_minutes': 10 },
    };
    expect(fingerprint(shuffled)).toStrictEqual(fingerprint(base()));
  });

  it.each(FINGERPRINT_GROUPS)('one changed row in %s changes only that group', (group) => {
    const changed: FingerprintInputs = { ...base(), [group]: [{ id: 'new', value: 1 }] };
    expect(changedGroups(fingerprint(base()), fingerprint(changed))).toStrictEqual([group]);
  });

  it('changed groups come in the order of the ten keys', () => {
    const after = fingerprint({ ...base(), shifts: [], leaves: [{ id: 'l1' }] });
    expect(changedGroups(fingerprint(base()), after)).toStrictEqual(['leaves', 'shifts']);
  });

  it('a missing stored digest counts as changed', () => {
    expect(changedGroups({}, fingerprint(base()))).toStrictEqual([...FINGERPRINT_GROUPS]);
  });

  it('a different bigint amount gives a different digest', () => {
    const one = fingerprint({ ...base(), salaries: [{ id: 's', basic: 300_000n }] });
    const two = fingerprint({ ...base(), salaries: [{ id: 's', basic: 300_001n }] });
    expect(one.salaries).not.toBe(two.salaries);
  });

  it('canonicalJson sorts keys, writes bigint as text and drops undefined', () => {
    expect(canonicalJson({ b: 1n, a: [2, null], c: undefined })).toBe('{"a":[2,null],"b":"1"}');
  });
});
