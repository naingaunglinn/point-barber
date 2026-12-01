import { type Mmk, moneyFromWire } from '@point/shared';
import { describe, expect, it } from 'vitest';

import {
  branchIdsOf,
  lineTotal,
  previousMonthWarning,
  subtotalsByBranch,
  sumOf,
} from './purchase-rules.js';

// add-purchases design D14 — the totals per branch of P2 (B1 30,000 · B2 0 · B3 55,000 = 85,000) and the
// month boundary of the `previous_month_pnl` warning at 2026-09-30T23:59:59+06:30 / 2026-10-01T00:00:00+06:30.

const B1 = '0199a3f2-0000-7000-8000-000000000001';
const B2 = '0199a3f2-0000-7000-8000-000000000002';
const B3 = '0199a3f2-0000-7000-8000-000000000003';
const cost = (amount: number): Mmk => moneyFromWire(amount);
const P2 = [
  { branch_id: B1, quantity: 5, unit_cost_amount: cost(6_000) },
  { branch_id: B3, quantity: 5, unit_cost_amount: cost(6_000) },
  { branch_id: B3, quantity: 5, unit_cost_amount: cost(5_000) },
  { branch_id: B2, quantity: 1, unit_cost_amount: cost(0) },
];

describe('purchase totals', () => {
  it('a line total is quantity × unit cost, a free sample is 0', () => {
    expect(lineTotal(P2[0]!)).toBe(30_000n);
    expect(lineTotal(P2[3]!)).toBe(0n);
  });

  it('P2: 85,000 = 30,000 + 0 + 55,000, one row per branch in id order', () => {
    expect(sumOf(P2)).toBe(85_000n);
    expect(subtotalsByBranch(P2)).toStrictEqual([
      { branch_id: B1, line_count: 1, quantity: 5, total: 30_000n },
      { branch_id: B2, line_count: 1, quantity: 1, total: 0n },
      { branch_id: B3, line_count: 2, quantity: 10, total: 55_000n },
    ]);
    expect(branchIdsOf(P2)).toStrictEqual([B1, B2, B3]);
  });

  it('sums above the safe integer range stay exact in BigInt', () => {
    expect(lineTotal({ quantity: 100_000, unit_cost_amount: cost(90_071_992_547) })).toBe(
      9_007_199_254_700_000n,
    );
  });
});

describe('previousMonthWarning (PU2 ★)', () => {
  const now = new Date('2026-10-05T10:00:00+06:30');

  it('30/Sep 6:00 PM warns with its date', () => {
    expect(previousMonthWarning(new Date('2026-09-30T18:00:00+06:30'), now)).toStrictEqual([
      { code: 'previous_month_pnl', params: { date: '2026-09-30' } },
    ]);
  });

  it('the last second of September warns, the first of October does not', () => {
    expect(previousMonthWarning(new Date('2026-09-30T23:59:59+06:30'), now)).toHaveLength(1);
    expect(previousMonthWarning(new Date('2026-10-01T00:00:00+06:30'), now)).toStrictEqual([]);
  });

  it('a 2025 date warns (no earlier limit)', () => {
    expect(previousMonthWarning(new Date('2025-01-02T10:00:00+06:30'), now)).toHaveLength(1);
  });
});
