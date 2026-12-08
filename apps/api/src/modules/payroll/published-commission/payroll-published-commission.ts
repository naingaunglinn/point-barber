import { Injectable } from '@nestjs/common';
import { PayrollPeriodType, PayrollRunStatus } from '@point/shared';
import { z } from 'zod';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type {
  PublishedCommission,
  PublishedCommissionFigure,
  PublishedCommissionQuery,
} from '../../commission/index.js';

// `PublishedCommission` of `commission` (add-commission-estimate design D1 · D-COM-04 · D-PAYR-06 · recorded reading 8):
// the final commission of one employee for a calendar month, read once the company's MONTHLY run of exactly that month
// is PUBLISHED (4) or PAID (5) and the employee has an entry in it. The amount is Σ `commission_results.commission_amount`
// of the employee in the run (0 when none). One read of three tables `payroll` owns, in one statement; a run in status
// 0 – 3 (including a reopened one), another period or an employee without an entry gives `null`. Registered in
// `PayrollModule.onModuleInit`. One database holds one company, as every other payroll read assumes.
const rowSchema = z.object({ entry_id: z.string(), amount: z.bigint() });

@Injectable()
export class PayrollPublishedCommission implements PublishedCommission {
  async find(tx: Tx, query: PublishedCommissionQuery): Promise<PublishedCommissionFigure | null> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT e.id::text AS entry_id,
             COALESCE((SELECT sum(cr.commission_amount) FROM commission_results cr
                        WHERE cr.payroll_run_id = r.id AND cr.employee_id = e.employee_id), 0)::bigint AS amount
        FROM payroll_runs r
        JOIN payroll_entries e ON e.payroll_run_id = r.id AND e.employee_id = ${query.employee_id}::uuid
       WHERE r.period_type = ${PayrollPeriodType.MONTHLY}
         AND r.period_start = ${query.month_start}::date
         AND r.period_end = ${query.month_end}::date
         AND r.status IN (${PayrollRunStatus.PUBLISHED}, ${PayrollRunStatus.PAID})
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT 1`;
    const [row] = rows;
    if (row === undefined) return null;
    const parsed = rowSchema.parse(row);
    return { commission_amount: parsed.amount, entry_id: parsed.entry_id };
  }
}
