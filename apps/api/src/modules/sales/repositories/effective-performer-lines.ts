import { SaleAdjustmentType } from '@point/shared';

import { Prisma } from '../../../generated/prisma/client.js';

// The one definition of a commissionable service line (add-commission-estimate design D6 · P4-RULE-15 · P5-RULE-02 ·
// D-COM-02 · D-COM-03 · CG-DB-05), shared by the port `CommissionableSales` (month and day figures) and
// `SaleCommissionBase` (the base of one sale) so they cannot drift: the effective performer of a line is the latest
// PERFORMER row of `sale_adjustments`, else the stored performer; a line counts its `line_total_amount` minus its refund
// items, at least 0. Each piece is a `Prisma.Sql` for a query that aliases `sale_items` as `si` and the refunds as
// `refunded`. When `add-sale-adjustments` replaces the sub-select with `EffectiveSale`, both queries change here.

/** The employee who performs the line `si` after the ledger. */
export const EFFECTIVE_PERFORMER = Prisma.sql`COALESCE(
  (SELECT sa.new_employee_id FROM sale_adjustments sa
    WHERE sa.sale_item_id = si.id AND sa.adjustment_type = ${SaleAdjustmentType.PERFORMER}
    ORDER BY sa.adjusted_at DESC, sa.id DESC LIMIT 1),
  si.performed_by_employee_id)`;

/** `LEFT JOIN LATERAL` that gives `refunded.amount`, the refund items of the line `si`. */
export const REFUNDED_OF_LINE = Prisma.sql`LEFT JOIN LATERAL (
  SELECT sum(ri.amount) AS amount FROM refund_items ri WHERE ri.sale_item_id = si.id) refunded ON true`;

/** The commissionable amount of the line `si`: net of discount and refunds, never below 0. */
export const NET_OF_LINE = Prisma.sql`GREATEST(si.line_total_amount - COALESCE(refunded.amount, 0), 0)`;
