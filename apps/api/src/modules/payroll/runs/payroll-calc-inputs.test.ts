import { describe, expect, it } from 'vitest';

import { changedGroups, fingerprint } from '../calc/fingerprint.js';
import { type LoadedInputs, fingerprintInputs } from './payroll-calc-inputs.js';

// add-payroll-runs task 3.9 — the ten groups the snapshot hashes (full per-group tests are task 4.9): a refund
// recorded after Calculate changes `refunds` and nothing else, a setting only `settings`.

const line = {
  sale_item_id: 'i1',
  employee_id: 'e1',
  branch_id: 'b3',
  business_date: '2026-09-21',
  line_total_amount: 10_000n,
  refunded_amount: 0n,
  description: 'Haircut',
};
const loaded = (over: Partial<LoadedInputs> = {}): LoadedInputs => ({
  period: { start: '2026-09-01', end: '2026-09-30' },
  now: new Date('2026-10-05T10:00:00+06:30'),
  categories: new Map(),
  salaries: [],
  assignments: [],
  lines: [line],
  refunds: [],
  originals: [],
  reversed: new Set(),
  exceptions: [],
  records: [],
  shifts: [],
  leaves: [],
  carry: new Map(),
  statuses: new Map(),
  frozen_run_ids: [],
  ...over,
});
const digest = (inputs: LoadedInputs, settings: Record<string, unknown> = { grace: 10 }) =>
  fingerprint(fingerprintInputs(inputs, settings));

describe('fingerprintInputs', () => {
  it('the same inputs give the same ten digests', () => {
    expect(digest(loaded())).toStrictEqual(digest(loaded()));
  });

  it('a refund of 3,000 on a line changes refunds only', () => {
    const refunded = loaded({ lines: [{ ...line, refunded_amount: 3_000n }] });
    expect(changedGroups(digest(loaded()), digest(refunded))).toStrictEqual(['refunds']);
  });

  it('a setting changes settings only; another run being frozen changes runs only', () => {
    expect(changedGroups(digest(loaded()), digest(loaded(), { grace: 5 }))).toStrictEqual([
      'settings',
    ]);
    expect(
      changedGroups(digest(loaded()), digest(loaded({ frozen_run_ids: ['r1'] }))),
    ).toStrictEqual(['runs']);
  });
});
