import { RefundKind } from '@point/shared';

import { CHANGE_RETURN_REASON } from './change-return-reason.js';

/**
 * `automatic_change`: the refund FINISH wrote for an over-transfer (owner B5). It has no column (DB Part 4),
 * so it is read as kind 2, `refunded_at` = the sale's `finished_at`, and the change-return reason: the
 * time alone would match a manual return made at a frozen test clock or a late entry (recorded reading 6).
 */
export function isAutomaticChange(
  refund: { readonly kind: number; readonly refunded_at: Date; readonly reason: string },
  saleFinishedAt: Date | null,
): boolean {
  return (
    refund.kind === RefundKind.OVERPAYMENT_RETURN &&
    saleFinishedAt !== null &&
    refund.refunded_at.getTime() === saleFinishedAt.getTime() &&
    refund.reason === CHANGE_RETURN_REASON
  );
}
