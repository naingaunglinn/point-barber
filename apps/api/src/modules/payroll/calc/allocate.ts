import { type Mmk, AllocationBasis } from '@point/shared';

import { largestRemainder } from './largest-remainder.js';

// The branch-allocation preview of one entry (D-PAYR-08 · P5-RULE-09 Allocation · owner RN5 = A): pure,
// bigint only. Row 54 persists the same result at finalize; this change returns it with `snapshot: false`.

/** What the sharing needs to know about one branch of the entry. Ties go in `code` order. */
export interface AllocationBranchInput {
  readonly branch_id: string;
  /** The branch code, the tie-break of the largest remainder and the order of the rows. */
  readonly code: string;
  /** Commission of the EARN lines made at this branch (the weight of the commission part). */
  readonly earn_commission: bigint;
  /** Minutes of the non-voided, closed records at this branch (basis 1). */
  readonly attendance_minutes: bigint;
  /** Minutes of the active shifts at this branch (basis 2). */
  readonly scheduled_minutes: bigint;
  /** The stored share of `payroll.manual_allocation` (basis 3), in any one unit (percent). */
  readonly manual_share: bigint;
}

export interface AllocationInput {
  readonly gross: Mmk;
  /**
   * The COMMISSION earning lines as finally set: the AUTO line (overridden or not) and every MANUAL
   * earning of the category COMMISSION (owner RN5 = A). It is split by `earn_commission` when any
   * branch has some; with no EARN line it joins the rest and follows the basis.
   */
  readonly commission_amount: Mmk;
  readonly branches: readonly AllocationBranchInput[];
  /** The fallback of basis 4; need not appear in `branches`. */
  readonly primary_branch: { readonly branch_id: string; readonly code: string };
}

export interface AllocationRow {
  readonly branch_id: string;
  /** `0.4998` — 4 decimals, Σ = `1.0000`, the last row (branch-code order) absorbing the rounding. */
  readonly ratio: string;
  readonly allocated_gross_amount: Mmk;
}

export interface Allocation {
  readonly snapshot: false;
  /** The basis used for the part that is not commission. */
  readonly basis: AllocationBasis;
  readonly rows: readonly AllocationRow[];
}

const RATIO_SCALE = 10_000n;

const weightOf = (basis: AllocationBasis, branch: AllocationBranchInput): bigint => {
  switch (basis) {
    case AllocationBasis.ATTENDANCE_HOURS:
      return branch.attendance_minutes;
    case AllocationBasis.SCHEDULED_HOURS:
      return branch.scheduled_minutes;
    case AllocationBasis.MANUAL_PERCENT:
      return branch.manual_share;
    case AllocationBasis.PRIMARY_BRANCH:
      return 0n;
  }
};

const ratioText = (units: bigint): string => {
  const whole = units / RATIO_SCALE;
  const fraction = (units % RATIO_SCALE).toString().padStart(4, '0');
  return `${whole}.${fraction}`;
};

/**
 * `basis` is the snapshot setting (1, 2 or 3). A basis that gives no weight at all (no minutes, no stored
 * share) falls back to 4: the whole rest goes to the primary branch. A gross of 0 gives no rows.
 */
export function allocate(input: AllocationInput, basis: AllocationBasis): Allocation {
  if (input.gross <= 0n) return { snapshot: false, basis, rows: [] };
  const ordered = [...input.branches].sort((a, b) =>
    a.code < b.code ? -1 : a.code > b.code ? 1 : 0,
  );
  const ids = ordered.map((branch) => branch.branch_id);

  const earnWeights = ordered.map((branch) => branch.earn_commission);
  const hasEarn = earnWeights.some((weight) => weight > 0n);
  const commissionPart = hasEarn ? input.commission_amount : 0n;
  const commissionShares = hasEarn
    ? largestRemainder(commissionPart, earnWeights)
    : ordered.map(() => 0n);

  const rest = input.gross - commissionPart;
  const restWeights = ordered.map((branch) => weightOf(basis, branch));
  const usable =
    basis !== AllocationBasis.PRIMARY_BRANCH && restWeights.some((weight) => weight > 0n);
  const usedBasis = usable ? basis : AllocationBasis.PRIMARY_BRANCH;
  const amounts = new Map<string, bigint>();
  const add = (branchId: string, amount: bigint): void => {
    amounts.set(branchId, (amounts.get(branchId) ?? 0n) + amount);
  };
  ids.forEach((id, index) => {
    add(id, commissionShares[index] ?? 0n);
  });
  if (usable) {
    largestRemainder(rest, restWeights).forEach((share, index) => {
      add(ids[index] ?? '', share);
    });
  } else {
    add(input.primary_branch.branch_id, rest);
  }

  const codeOf = new Map(ordered.map((branch) => [branch.branch_id, branch.code]));
  codeOf.set(
    input.primary_branch.branch_id,
    codeOf.get(input.primary_branch.branch_id) ?? input.primary_branch.code,
  );
  const kept = [...amounts.entries()]
    .filter(([, amount]) => amount > 0n)
    .sort(([a], [b]) => {
      const ca = codeOf.get(a) ?? '';
      const cb = codeOf.get(b) ?? '';
      return ca < cb ? -1 : ca > cb ? 1 : 0;
    });

  let used = 0n;
  const rows = kept.map(([branchId, amount], index): AllocationRow => {
    const last = index === kept.length - 1;
    // half-up to 4 decimals; the last row takes what is left of 1.0000
    const units = last
      ? RATIO_SCALE - used
      : (amount * RATIO_SCALE * 2n + input.gross) / (input.gross * 2n);
    used += units;
    return { branch_id: branchId, ratio: ratioText(units), allocated_gross_amount: amount as Mmk };
  });
  return { snapshot: false, basis: usedBasis, rows };
}
