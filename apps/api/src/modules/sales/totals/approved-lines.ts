import { SaleItemLineType } from '@point/shared';

// The lines an approved discount request applies to (P4-RULE-06 · owner B7 d · add-discount-requests
// D4): the lines that existed at the decision. Pure — the caller reads `decided_at` and the lines after
// the sale row lock, so the rule stays a function of values (no clock here).

export interface ApprovableLine {
  readonly id: string;
  readonly line_type: number;
  readonly created_at: Date;
  /** A line with `removed_at` set counts for nothing (the row is kept — D-DAT-05). */
  readonly removed_at: Date | null;
}

/**
 * The ids of the lines that are not removed, are not the transport fee and were created at or before
 * `decidedAt` (`created_at ≤ decided_at`, to the millisecond: `10:15:00.000` counts, `10:15:00.001` not).
 */
export function approvedLineIds(lines: readonly ApprovableLine[], decidedAt: Date): string[] {
  const decided = decidedAt.getTime();
  return lines
    .filter(
      (line) =>
        line.removed_at === null &&
        line.line_type !== SaleItemLineType.TRANSPORT_FEE &&
        line.created_at.getTime() <= decided,
    )
    .map((line) => line.id);
}
