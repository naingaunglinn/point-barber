import { Injectable } from '@nestjs/common';
import { SaleItemLineType } from '@point/shared';
import { z } from 'zod';

import type { Tx } from '../../../common/database/transaction-runner.js';
import {
  EFFECTIVE_PERFORMER,
  NET_OF_LINE,
  REFUNDED_OF_LINE,
} from '../repositories/effective-performer-lines.js';

// `SaleCommissionBase` (add-commission-estimate design D6 · P4-RULE-20 · P4-RULE-15 · P5-RULE-02 · D-COM-02 / 03): the
// commissionable base of ONE sale for one employee — the sum, over the non-removed SERVICE lines of the sale whose
// effective performer is that employee, of the line total (net of discount) minus the refund items of the line, a line
// at least 0. TRANSPORT_FEE and PRODUCT lines do not count. It shares the three SQL pieces of the port
// `CommissionableSales` (`effective-performer-lines.ts`), so for any month Σ of this over the employee's finished sales
// equals the port's figure. A read of tables `sales` owns; `null` when the employee performs no such line.
const rowSchema = z.object({ lines: z.number().int(), base: z.bigint() });

@Injectable()
export class SaleCommissionBase {
  async forPerformer(tx: Tx, saleId: string, employeeId: string): Promise<bigint | null> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT count(*)::int AS lines, COALESCE(sum(${NET_OF_LINE}), 0)::bigint AS base
        FROM sale_items si
        ${REFUNDED_OF_LINE}
       WHERE si.sale_id = ${saleId}::uuid
         AND si.line_type = ${SaleItemLineType.SERVICE}
         AND si.removed_at IS NULL
         AND ${EFFECTIVE_PERFORMER} = ${employeeId}::uuid`;
    const [row] = rows;
    const parsed = rowSchema.parse(row);
    return parsed.lines === 0 ? null : parsed.base;
  }
}
