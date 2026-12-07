import { Injectable } from '@nestjs/common';
import { type BusinessDate, SaleAdjustmentType, SaleStatus, businessDateOf } from '@point/shared';
import { z } from 'zod';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';

// The two reads `sales` serves to the payroll run (add-payroll-runs design D1 · task 3.2): FINISHED SERVICE
// lines with the effective performer, and refund items. Each is one set-based statement for all employees,
// ordered by its primary key so a page is cut by `id > cursor` (CG-PERF-02 · CG-DB-09). `sales` owns the
// tables; `payroll` never reads them (ADR-001 rule 1).

const LINE_TYPE_SERVICE = 1;

const lineSchema = z.object({
  sale_item_id: z.uuid(),
  employee_id: z.uuid(),
  branch_id: z.uuid(),
  business_date: z.date(),
  line_total_amount: z.bigint(),
  refunded_amount: z.bigint(),
  description: z.string(),
});

const refundSchema = z.object({
  refund_item_id: z.uuid(),
  refund_id: z.uuid(),
  sale_item_id: z.uuid(),
  refunded_at: z.date(),
  business_date: z.date(),
  amount: z.bigint(),
  description: z.string(),
});

export interface ServiceLineRow {
  readonly sale_item_id: string;
  readonly employee_id: string;
  readonly branch_id: string;
  readonly business_date: BusinessDate;
  readonly line_total_amount: bigint;
  readonly refunded_amount: bigint;
  readonly description: string;
}

export interface RefundItemInputRow {
  readonly refund_item_id: string;
  readonly refund_id: string;
  readonly sale_item_id: string;
  readonly refunded_at: Date;
  readonly business_date: BusinessDate;
  readonly amount: bigint;
  readonly description: string;
}

const day = (value: BusinessDate): Date => new Date(`${value}T00:00:00Z`);

@Injectable()
export class PayrollInputsRepository {
  /**
   * The SERVICE lines (not removed) of FINISHED sales with `business_date` in `from` … `to`, after `cursor`
   * (a sale item id), at most `limit` + 1 rows. The performer is `COALESCE(latest PERFORMER adjustment,
   * performed_by_employee_id)` — the latest by (`adjusted_at`, `id`) as `foldLedger` decides — and a line with
   * no performer is left out. `refunded_amount` sums the refund items of the line recorded at or before `cutoff`.
   */
  async serviceLines(
    db: Tx,
    input: {
      readonly from: BusinessDate;
      readonly to: BusinessDate;
      readonly cursor: string | null;
      readonly limit: number;
      readonly cutoff: Date;
    },
  ): Promise<ServiceLineRow[]> {
    const after =
      input.cursor === null ? Prisma.empty : Prisma.sql`AND si.id > ${input.cursor}::uuid`;
    const rows = await db.$queryRaw<unknown[]>`
      SELECT si.id AS sale_item_id,
        COALESCE(adj.new_employee_id, si.performed_by_employee_id) AS employee_id,
        s.branch_id, s.business_date, si.line_total_amount,
        COALESCE(rf.refunded, 0)::bigint AS refunded_amount,
        si.description_mm AS description
      FROM sale_items si
      JOIN sales s ON s.id = si.sale_id
      LEFT JOIN LATERAL (
        SELECT a.new_employee_id FROM sale_adjustments a
        WHERE a.sale_item_id = si.id AND a.adjustment_type = ${SaleAdjustmentType.PERFORMER}::smallint
        ORDER BY a.adjusted_at DESC, a.id DESC LIMIT 1
      ) adj ON true
      LEFT JOIN LATERAL (
        SELECT sum(ri.amount) AS refunded FROM refund_items ri
        JOIN refunds r ON r.id = ri.refund_id
        WHERE ri.sale_item_id = si.id AND r.refunded_at <= ${input.cutoff}::timestamptz
      ) rf ON true
      WHERE s.status = ${SaleStatus.FINISHED}::smallint AND si.line_type = ${LINE_TYPE_SERVICE}::smallint
        AND si.removed_at IS NULL
        AND s.business_date BETWEEN ${day(input.from)}::date AND ${day(input.to)}::date
        AND COALESCE(adj.new_employee_id, si.performed_by_employee_id) IS NOT NULL
        ${after}
      ORDER BY si.id
      LIMIT ${input.limit + 1}::int`;
    return rows.map((raw) => {
      const row = lineSchema.parse(raw);
      return { ...row, business_date: businessDateOf(row.business_date) };
    });
  }

  /**
   * The refund items of refunds with `business_date` in `from` … `to`, optionally recorded after
   * `recorded_after`, after `cursor` (a refund item id), at most `limit` + 1 rows.
   */
  async refundItems(
    db: Tx,
    input: {
      readonly from: BusinessDate;
      readonly to: BusinessDate;
      readonly cursor: string | null;
      readonly limit: number;
      readonly recorded_after?: Date;
    },
  ): Promise<RefundItemInputRow[]> {
    const after =
      input.cursor === null ? Prisma.empty : Prisma.sql`AND ri.id > ${input.cursor}::uuid`;
    const recorded =
      input.recorded_after === undefined
        ? Prisma.empty
        : Prisma.sql`AND r.refunded_at > ${input.recorded_after}::timestamptz`;
    const rows = await db.$queryRaw<unknown[]>`
      SELECT ri.id AS refund_item_id, ri.refund_id, ri.sale_item_id, r.refunded_at, r.business_date, ri.amount,
        si.description_mm AS description
      FROM refund_items ri
      JOIN refunds r ON r.id = ri.refund_id
      JOIN sale_items si ON si.id = ri.sale_item_id
      WHERE r.business_date BETWEEN ${day(input.from)}::date AND ${day(input.to)}::date
        ${recorded}
        ${after}
      ORDER BY ri.id
      LIMIT ${input.limit + 1}::int`;
    return rows.map((raw) => {
      const row = refundSchema.parse(raw);
      return { ...row, business_date: businessDateOf(row.business_date) };
    });
  }
}
