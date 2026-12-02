import { describe, expect, it } from 'vitest';

import type { TierInsert } from '../repositories/commission-plans.repository.js';
import { type StoredRange, planTierReplacement } from './tier-replacement.js';

// add-commission-plans task 2.8 (design D7 · owner CP1 = A) — the statement order of a tier replacement, as a
// pure function: delete the surplus, update the kept tiers so that each is updated after the neighbour into
// whose range it grows, insert the new orders last.

const stored = (...bounds: (number | null)[]): StoredRange[] =>
  bounds.map((to, index) => ({
    tier_order: index + 1,
    from_amount: BigInt(index === 0 ? 0 : (bounds[index - 1] as number)),
    to_amount: to === null ? null : BigInt(to),
  }));
const rows = (...bounds: (number | null)[]): TierInsert[] =>
  stored(...bounds).map((tier) => ({ ...tier, id: `t${tier.tier_order}`, rate_percent: '10' }));
const orders = (plan: ReturnType<typeof planTierReplacement>) =>
  plan.updates.map((tier) => tier.tier_order);

describe('planTierReplacement', () => {
  it('the first boundary up: tier 2 first, then tier 1', () => {
    expect(
      orders(planTierReplacement(stored(2_000_000, null), rows(2_500_000, null))),
    ).toStrictEqual([2, 1]);
  });

  it('the first boundary down: tier 1 first, then tier 2', () => {
    expect(
      orders(planTierReplacement(stored(2_000_000, null), rows(1_500_000, null))),
    ).toStrictEqual([1, 2]);
  });

  it('one boundary up and one down: the middle tier first, then the outer two', () => {
    const plan = planTierReplacement(
      stored(1_000_000, 2_000_000, null),
      rows(1_500_000, 1_800_000, null),
    );
    expect(orders(plan)[0]).toBe(2);
    expect([...orders(plan)].sort()).toStrictEqual([1, 2, 3]);
  });

  it('fewer tiers: the surplus is deleted and tier 1 is updated to the open end', () => {
    const plan = planTierReplacement(stored(2_000_000, null), rows(null));
    expect(plan.deleteAbove).toBe(1);
    expect(orders(plan)).toStrictEqual([1]);
    expect(plan.updates[0]?.to_amount).toBeNull();
    expect(plan.inserts).toStrictEqual([]);
  });

  it('more tiers: tier 1 is updated before tier 2 is inserted', () => {
    const plan = planTierReplacement(stored(null), rows(1_000_000, null));
    expect(orders(plan)).toStrictEqual([1]);
    expect(plan.inserts.map((tier) => tier.tier_order)).toStrictEqual([2]);
  });

  it('a longer list inserts the new orders ascending', () => {
    const plan = planTierReplacement(
      stored(1_000_000, null),
      rows(1_000_000, 2_000_000, 3_000_000, null),
    );
    expect(plan.inserts.map((tier) => tier.tier_order)).toStrictEqual([3, 4]);
  });
});
