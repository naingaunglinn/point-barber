import { Injectable } from '@nestjs/common';
import { SaleAdjustmentType, SaleItemLineType, SaleStatus } from '@point/shared';
import { z } from 'zod';

import { Prisma } from '../../../generated/prisma/client.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import type { CommissionableRequest } from '../../commission/index.js';

// The commissionable base of add-commission-plans design D6 (P5.CMS.01 · P5-RULE-02 · D-COM-02 · D-COM-03 ·
// CG-DB-05): one `$queryRaw` tagged template whose `VALUES` list holds the requests, whatever their number.
// Per request it sums the SERVICE lines (`removed_at IS NULL`) of FINISHED sales whose `business_date` is in
// `from`..`to` (the branch when the request names one, `finished_at < before` when it sets one), where the
// effective performer — the latest PERFORMER row of `sale_adjustments` of the line, else the stored
// performer (P4-RULE-15) — is the request's employee. A line counts `line_total_amount` minus its refund
// items, at least 0. Reads only; the three tables belong to `sales`.

const rowSchema = z.object({ key: z.string(), base: z.bigint() });

@Injectable()
export class CommissionableSalesRepository {
  /** One row per request, in no order; a request without sales has the base 0n. */
  async bases(
    tx: Tx,
    requests: readonly CommissionableRequest[],
  ): Promise<{ key: string; base: bigint }[]> {
    if (requests.length === 0) return [];
    const values = Prisma.join(
      requests.map(
        (request) =>
          Prisma.sql`(${request.key}::text, ${request.employee_id}::uuid, ${request.branch_id}::uuid,
            ${request.from}::date, ${request.to}::date, ${request.before ?? null}::timestamptz)`,
      ),
    );
    const rows = await tx.$queryRaw<unknown[]>`
      WITH req (key, employee_id, branch_id, from_date, to_date, before_at) AS (VALUES ${values})
      SELECT req.key AS key, COALESCE(sum(GREATEST(si.line_total_amount - COALESCE(refunded.amount, 0), 0)), 0)::bigint AS base
      FROM req
      LEFT JOIN sales s
        ON s.status = ${SaleStatus.FINISHED}
       AND s.business_date BETWEEN req.from_date AND req.to_date
       AND (req.branch_id IS NULL OR s.branch_id = req.branch_id)
       AND (req.before_at IS NULL OR s.finished_at < req.before_at)
      LEFT JOIN sale_items si
        ON si.sale_id = s.id
       AND si.line_type = ${SaleItemLineType.SERVICE}
       AND si.removed_at IS NULL
       AND COALESCE(
             (SELECT sa.new_employee_id FROM sale_adjustments sa
               WHERE sa.sale_item_id = si.id AND sa.adjustment_type = ${SaleAdjustmentType.PERFORMER}
               ORDER BY sa.adjusted_at DESC, sa.id DESC LIMIT 1),
             si.performed_by_employee_id) = req.employee_id
      LEFT JOIN LATERAL (SELECT sum(ri.amount) AS amount FROM refund_items ri WHERE ri.sale_item_id = si.id) refunded ON true
      GROUP BY req.key`;
    return rows.map((row) => rowSchema.parse(row));
  }
}
