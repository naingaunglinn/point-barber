import type { TierInsert } from '../repositories/commission-plans.repository.js';

// Replacing the tiers of a never-assigned plan (add-commission-plans design D7 · owner CP1 = A): the order of
// the statements. `commission_plan_tiers_no_overlap` and `(commission_plan_id, tier_order)` are checked per
// statement, so a tier may only grow into the range of a neighbour after that neighbour has moved away.

/** A stored tier as the replacement reads it: its range only (the rate never collides). */
export interface StoredRange {
  readonly tier_order: number;
  readonly from_amount: bigint;
  readonly to_amount: bigint | null;
}

export interface TierPlan {
  /** Tier orders above the new count: deleted first. */
  readonly deleteAbove: number;
  /** The kept tiers in the order they are updated. */
  readonly updates: readonly Omit<TierInsert, 'id'>[];
  /** The tiers above the old count, ascending: inserted last. */
  readonly inserts: readonly TierInsert[];
}

/** An open end sorts after every amount. */
const END = (value: bigint | null): bigint | 'open' => (value === null ? 'open' : value);
const higher = (a: bigint | null, b: bigint | null): boolean => {
  const [x, y] = [END(a), END(b)];
  if (x === y) return false;
  if (x === 'open') return true;
  if (y === 'open') return false;
  return x > y;
};

/**
 * The statements of a replacement. For boundary j (between tiers j and j+1) of the kept tiers: when the new
 * boundary is higher than the old one tier j grows into tier j+1, so tier j+1 is updated first; when it is
 * lower tier j+1 grows into tier j, so tier j is updated first. The dependencies point one way along each
 * boundary, so a topological sort never meets a loop.
 */
export function planTierReplacement(
  stored: readonly StoredRange[],
  next: readonly TierInsert[],
): TierPlan {
  const kept = Math.min(stored.length, next.length);
  // `before[j]` = the tiers that must be updated before tier j (orders from 1).
  const before = new Map<number, number[]>();
  for (let order = 1; order <= kept; order += 1) before.set(order, []);
  for (let order = 1; order < kept; order += 1) {
    const oldBoundary = stored[order - 1]?.to_amount ?? null;
    const newBoundary = next[order - 1]?.to_amount ?? null;
    if (higher(newBoundary, oldBoundary)) before.get(order)?.push(order + 1);
    else if (higher(oldBoundary, newBoundary)) before.get(order + 1)?.push(order);
  }
  const done = new Set<number>();
  const order: number[] = [];
  while (order.length < kept) {
    const ready = [...before.entries()].filter(
      ([tier, needs]) => !done.has(tier) && needs.every((need) => done.has(need)),
    );
    const first = ready[0];
    if (first === undefined) throw new Error('tier replacement: a loop in the update order');
    done.add(first[0]);
    order.push(first[0]);
  }
  return {
    deleteAbove: next.length,
    updates: order.map((tier) => {
      const { id: _id, ...row } = next[tier - 1] as TierInsert;
      return row;
    }),
    inserts: next.slice(stored.length),
  };
}
