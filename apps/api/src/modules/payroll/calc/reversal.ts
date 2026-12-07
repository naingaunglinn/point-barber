import { type BusinessDate, type Mmk, negateMoney } from '@point/shared';

import type { CommissionResultDraft } from './commission-results.js';

// The REVERSAL candidates of a run (P5-RULE-02 · D-COM-04 · owner RN3 = B · add-payroll-runs task 3.8): pure,
// bigint only. A refund item becomes a REVERSAL line when its sale line has an EARN line in a run of status
// 3, 4 or 5, the refund was recorded after that run's `calculated_at`, its business date lies in this run's
// period, and no run has reversed it yet. A refund dated in a gap matches no run, so it waits and is picked
// up by the first run created later whose period holds its date (the period test is the only date rule).

/** An EARN line of a run in status 3, 4 or 5 — the original of a reversal. */
export interface OriginalEarnLine {
  readonly id: string;
  readonly sale_item_id: string;
  readonly employee_id: string;
  /** The assignment of the result the EARN line hangs on (`commission_results.employee_commission_plan_id`). */
  readonly employee_commission_plan_id: string;
  readonly branch_id: string;
  /** `commission_result_lines.rate_percent` as stored, a decimal with up to 4 decimals (`15.0000`). */
  readonly rate_percent: string;
  /** `calculated_at` of the original run. */
  readonly run_calculated_at: Date;
}

/** A refund item, with the service description of its sale line for the label. */
export interface RefundCandidate {
  readonly refund_item_id: string;
  readonly sale_item_id: string;
  readonly refunded_at: Date;
  readonly business_date: BusinessDate;
  readonly amount: bigint;
  readonly description: string;
}

/** One REVERSAL result line to write; the label is built from `refund_date`, `description` and `refund_amount`. */
export interface ReversalLine {
  readonly refund_item_id: string;
  readonly original_line_id: string;
  readonly employee_id: string;
  /** The original assignment: the result it hangs on, or a new result keyed by it (no assignment in the period). */
  readonly original_assignment_id: string;
  readonly branch_id: string;
  readonly base_amount: Mmk;
  readonly rate_percent: string;
  readonly commission_amount: Mmk;
  readonly refund_date: BusinessDate;
  readonly refund_amount: Mmk;
  readonly description: string;
}

const RATE = /^(\d+)(?:\.(\d{1,4}))?$/;

/** A stored rate in ten-thousandths of a percent (`15.0441` → 150,441n); text only, never a float. */
function rateUnits(rate: string): bigint {
  const match = RATE.exec(rate.trim());
  if (match === null) throw new RangeError(`Not a rate with up to 4 decimals: ${rate}`);
  const [, whole = '0', fraction = ''] = match;
  return BigInt(whole) * 10_000n + BigInt(fraction.padEnd(4, '0'));
}

/** `round_half_up(refunded × rate ÷ 100)` in one integer step (amount ≥ 0). */
export function reversalCommission(refunded: Mmk, rate_percent: string): Mmk {
  if (refunded < 0n) throw new RangeError('A refund amount must be ≥ 0');
  return ((refunded * rateUnits(rate_percent) + 500_000n) / 1_000_000n) as Mmk;
}

/**
 * The reversals of the run whose period is `period`: refunds in the period, with an original EARN line (by
 * sale item), recorded after the original run's `calculated_at`, not in `alreadyReversed` (the refund items that
 * a REVERSAL line of another run holds — `commission_result_lines_one_reversal`). Order: refund date, then
 * refund item id, so two Calculates give the same rows.
 */
export function reversalLines(
  refunds: readonly RefundCandidate[],
  originals: readonly OriginalEarnLine[],
  period: { readonly start: BusinessDate; readonly end: BusinessDate },
  alreadyReversed: ReadonlySet<string>,
): ReversalLine[] {
  const bySaleItem = new Map(originals.map((line) => [line.sale_item_id, line]));
  return refunds
    .filter((refund) => refund.business_date >= period.start && refund.business_date <= period.end)
    .filter((refund) => !alreadyReversed.has(refund.refund_item_id))
    .flatMap((refund) => {
      const original = bySaleItem.get(refund.sale_item_id);
      if (original === undefined || refund.refunded_at <= original.run_calculated_at) return [];
      const amount = refund.amount as Mmk;
      return [
        {
          refund_item_id: refund.refund_item_id,
          original_line_id: original.id,
          employee_id: original.employee_id,
          original_assignment_id: original.employee_commission_plan_id,
          branch_id: original.branch_id,
          base_amount: negateMoney(amount),
          rate_percent: original.rate_percent,
          commission_amount: negateMoney(reversalCommission(amount, original.rate_percent)),
          refund_date: refund.business_date,
          refund_amount: amount,
          description: refund.description,
        },
      ];
    })
    .sort(
      (a, b) =>
        (a.refund_date < b.refund_date ? -1 : a.refund_date > b.refund_date ? 1 : 0) ||
        (a.refund_item_id < b.refund_item_id ? -1 : a.refund_item_id > b.refund_item_id ? 1 : 0),
    );
}

/** A result of the run with the REVERSAL lines that hang on it. */
export interface ResultWithReversals extends CommissionResultDraft {
  /** True for a result made only to hold reversals (no assignment of the employee overlaps the period). */
  readonly reversal_only: boolean;
  readonly reversals: readonly ReversalLine[];
}

/**
 * Hangs each reversal on the result keyed by the original assignment; when the employee has no result in the
 * period (no assignment overlaps it) a new result keyed by the original assignment is made, with
 * `commissionable_amount` 0, `commission_amount` 0 and `effective_rate_percent` 0 (P5-RULE-02, owner RN3 = B).
 * A reversal of an employee who has another assignment in the period but not the original one is returned in
 * `unattached`: the spec names neither case, so nothing is guessed (see the report of task 3.8).
 */
export function attachReversals(
  results: readonly CommissionResultDraft[],
  reversals: readonly ReversalLine[],
  period: { readonly start: BusinessDate; readonly end: BusinessDate },
): { results: ResultWithReversals[]; unattached: ReversalLine[] } {
  const held = new Map<string, ReversalLine[]>();
  const made = new Map<string, ResultWithReversals>();
  const unattached: ReversalLine[] = [];
  const keyed = new Set(results.map((result) => result.assignment_id));
  const employees = new Set(results.map((result) => result.employee_id));
  for (const reversal of reversals) {
    const key = reversal.original_assignment_id;
    if (keyed.has(key)) {
      held.set(key, [...(held.get(key) ?? []), reversal]);
    } else if (employees.has(reversal.employee_id)) {
      unattached.push(reversal);
    } else {
      const existing = made.get(key);
      made.set(key, {
        assignment_id: key,
        employee_id: reversal.employee_id,
        window: period,
        commissionable_amount: 0n,
        commission_amount: 0n,
        effective_rate_percent: 0,
        tier_breakdown: [],
        earn_lines: [],
        reversal_only: true,
        reversals: [...(existing?.reversals ?? []), reversal],
      });
    }
  }
  return {
    results: [
      ...results.map((result) => ({
        ...result,
        reversal_only: false,
        reversals: held.get(result.assignment_id) ?? [],
      })),
      ...made.values(),
    ],
    unattached,
  };
}
