import { Injectable } from '@nestjs/common';
import {
  DIFFERENCE_LINK_TOKEN,
  RefundKind,
  SaleAdjustmentType,
  SaleItemLineType,
  SaleStatus,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { TableSpec } from '../../platform/index.js';
import { effectiveSaleCtes } from './effective-sale.repository.js';
import {
  type LineFilter,
  isLineFiltered,
  lineMatch,
} from './sales-revenue-breakdown.repository.js';
import { type DateRange, type ScopeFilter, scopeOf } from './sales-revenue.repository.js';

// The statements of report ① beside `SalesRevenue` (add-reports-sales tasks 3.4 and 3.6 · design D6 · D8 · P8-RULE-15
// ① · AD-RPT-03 · D-VIS-12 / 13 · reading 17 · owner RS-M2 = A): the flag counts and the `detail=sales` table. Read
// only, inside the report's one snapshot. The performers are the EFFECTIVE ones (the latest PERFORMER adjustment,
// `effectiveSaleCtes`). A sale shows only `identified`, never a customer's name or phone (AD-PERM-05 · owner C1).
// The standing read-only exception of CG-ARCH-02 applies (`visits`, `employees`, `services`, `products`).

const between = (alias: string, range: DateRange): Prisma.Sql =>
  Prisma.sql`${Prisma.raw(`${alias}.business_date`)} BETWEEN ${range.from}::date AND ${range.to}::date`;

/** The FINISHED sales `s` of the period; under a line filter only those with at least one matching line. */
function periodSales(
  scope: ScopeFilter,
  range: DateRange,
  lines: LineFilter | undefined,
): Prisma.Sql {
  const matching = isLineFiltered(lines)
    ? Prisma.sql`AND EXISTS (
        SELECT 1 FROM sale_items i
        LEFT JOIN services sv ON sv.id = i.service_id
        LEFT JOIN products pr ON pr.id = i.product_id
        WHERE i.sale_id = s.id AND i.removed_at IS NULL AND ${lineMatch(lines)})`
    : Prisma.empty;
  return Prisma.sql`s.status = ${SaleStatus.FINISHED} AND ${between('s', range)} AND ${scopeOf('s', scope)} ${matching}`;
}

/** The four flags of a sale `s` with its visit `v` and the visit's barber `pe` (the same rules as report ②). */
const FLAGS = {
  late_entry: Prisma.sql`COALESCE(v.is_late_entry, false)`,
  price_overridden: Prisma.sql`EXISTS (
    SELECT 1 FROM sale_items o
    WHERE o.sale_id = s.id AND o.removed_at IS NULL AND o.line_type = ${SaleItemLineType.SERVICE}
      AND o.price_override_reason IS NOT NULL)`,
  difference_sales: Prisma.sql`EXISTS (
    SELECT 1 FROM sale_adjustments d
    WHERE d.adjustment_type = ${SaleAdjustmentType.OTHER}
      AND starts_with(d.reason, ${DIFFERENCE_LINK_TOKEN} || s.id::text || ':'))`,
  proxy_recorded: Prisma.sql`COALESCE(v.proxy_reason IS NOT NULL OR v.started_by_user_id <> pe.user_id, false)`,
} as const;

export const SALE_FLAG_CODES = Object.keys(FLAGS) as (keyof typeof FLAGS)[];

const cell = (alias: string): Prisma.Sql => {
  const a = Prisma.raw(alias);
  return Prisma.sql`CASE WHEN ${a}.id IS NULL THEN NULL ELSE jsonb_build_object('id', ${a}.id,
    'name_mm', ${a}.name_mm, 'name_en', ${a}.name_en) END`;
};

export type SaleFlagCounts = Record<keyof typeof FLAGS, bigint>;

@Injectable()
export class SalesReportRepository {
  /** How many sales of the period carry each flag (a sale counts once per flag). */
  async flagCounts(
    db: Tx,
    scope: ScopeFilter,
    range: DateRange,
    lines: LineFilter | undefined,
  ): Promise<SaleFlagCounts> {
    const rows = await db.$queryRaw<SaleFlagCounts[]>`
      SELECT count(*) FILTER (WHERE ${FLAGS.late_entry})::bigint AS late_entry,
             count(*) FILTER (WHERE ${FLAGS.price_overridden})::bigint AS price_overridden,
             count(*) FILTER (WHERE ${FLAGS.difference_sales})::bigint AS difference_sales,
             count(*) FILTER (WHERE ${FLAGS.proxy_recorded})::bigint AS proxy_recorded
      FROM sales s
      LEFT JOIN visits v ON v.id = s.visit_id
      LEFT JOIN employees pe ON pe.id = v.performed_by_employee_id
      WHERE ${periodSales(scope, range, lines)}`;
    return (
      rows[0] ?? { late_entry: 0n, price_overridden: 0n, difference_sales: 0n, proxy_recorded: 0n }
    );
  }

  /**
   * `detail=sales`: one row per FINISHED sale. Under a line filter the row's discount and total are those of the
   * matching lines, its refunded amount the refund items of those lines, and its service charge and tax null.
   * `refunded` is every kind 1 refund of the sale, whatever its date. Newest finish first.
   */
  salesTable(
    scope: ScopeFilter,
    range: DateRange,
    lines: LineFilter | undefined,
  ): Pick<TableSpec, 'source' | 'sorts' | 'allowed' | 'totals'> {
    const filtered = isLineFiltered(lines);
    const amounts = filtered
      ? Prisma.sql`
        COALESCE(m.discount, 0)::bigint AS discount,
        NULL::bigint AS service_charge,
        NULL::bigint AS tax,
        COALESCE(m.total, 0)::bigint AS total,
        COALESCE(mr.refunded, 0)::bigint AS refunded`
      : Prisma.sql`
        s.discount_amount::bigint AS discount,
        s.service_charge_amount::bigint AS service_charge,
        s.tax_amount::bigint AS tax,
        s.total_amount::bigint AS total,
        COALESCE(sr.refunded, 0)::bigint AS refunded`;
    const refundJoin = filtered
      ? Prisma.sql`LEFT JOIN LATERAL (
          SELECT SUM(ri.amount) AS refunded
          FROM refund_items ri
          JOIN refunds r ON r.id = ri.refund_id AND r.kind = ${RefundKind.SALE_REFUND}
          JOIN sale_items i ON i.id = ri.sale_item_id
          LEFT JOIN services sv ON sv.id = i.service_id
          LEFT JOIN products pr ON pr.id = i.product_id
          WHERE r.sale_id = s.id AND ${lineMatch(lines)}) mr ON TRUE`
      : Prisma.sql`LEFT JOIN LATERAL (
          SELECT SUM(r.amount) AS refunded FROM refunds r
          WHERE r.sale_id = s.id AND r.kind = ${RefundKind.SALE_REFUND}) sr ON TRUE`;
    const source = Prisma.sql`
      WITH ${effectiveSaleCtes(Prisma.sql`SELECT s.id FROM sales s WHERE ${periodSales(scope, range, lines)}`)}
      SELECT s.id, s.receipt_number, to_char(s.business_date, 'YYYY-MM-DD') AS business_date,
             ${cell('b')} AS branch,
             CASE WHEN s.visit_id IS NOT NULL THEN 'service'
                  WHEN EXISTS (SELECT 1 FROM sale_items k WHERE k.sale_id = s.id AND k.removed_at IS NULL
                                 AND k.line_type IN (${SaleItemLineType.SERVICE}, ${SaleItemLineType.TRANSPORT_FEE}))
                    THEN 'difference'
                  ELSE 'product_only' END AS kind,
             COALESCE((
               SELECT jsonb_agg(p.c ORDER BY p.n, p.id)
               FROM (
                 SELECT DISTINCT e.id, e.name_mm AS n, ${cell('e')} AS c
                 FROM sale_items pi
                 LEFT JOIN eff_performer ep ON ep.target_id = pi.id
                 JOIN employees e ON e.id = COALESCE(ep.value_id, pi.performed_by_employee_id)
                 WHERE pi.sale_id = s.id AND pi.removed_at IS NULL AND pi.line_type = ${SaleItemLineType.SERVICE}
               ) p), '[]'::jsonb) AS performers,
             (s.customer_id IS NOT NULL) AS identified,
             ${amounts},
             array_remove(ARRAY[
               CASE WHEN ${FLAGS.late_entry} THEN 'late_entry' END,
               CASE WHEN ${FLAGS.price_overridden} THEN 'price_overridden' END,
               CASE WHEN ${FLAGS.difference_sales} THEN 'difference_sales' END,
               CASE WHEN ${FLAGS.proxy_recorded} THEN 'proxy_recorded' END], NULL) AS flags,
             s.finished_at
      FROM sales s
      JOIN branches b ON b.id = s.branch_id
      LEFT JOIN visits v ON v.id = s.visit_id
      LEFT JOIN employees pe ON pe.id = v.performed_by_employee_id
      ${
        filtered
          ? Prisma.sql`LEFT JOIN LATERAL (
          SELECT SUM(i.line_total_amount) AS total, SUM(i.line_discount_amount) AS discount
          FROM sale_items i
          LEFT JOIN services sv ON sv.id = i.service_id
          LEFT JOIN products pr ON pr.id = i.product_id
          WHERE i.sale_id = s.id AND i.removed_at IS NULL AND ${lineMatch(lines)}) m ON TRUE`
          : Prisma.empty
      }
      ${refundJoin}
      WHERE ${periodSales(scope, range, lines)}`;
    return {
      source,
      sorts: {
        finished_at: { column: 'finished_at', type: 'timestamptz' },
        total: { column: 'total', type: 'bigint' },
      },
      allowed: ['-finished_at', 'finished_at', '-total', 'total'],
      totals: filtered
        ? Prisma.sql`SELECT coalesce(sum(discount), 0)::bigint AS discount, NULL::bigint AS service_charge,
            NULL::bigint AS tax, coalesce(sum(total), 0)::bigint AS total,
            coalesce(sum(refunded), 0)::bigint AS refunded FROM rows`
        : Prisma.sql`SELECT coalesce(sum(discount), 0)::bigint AS discount,
            coalesce(sum(service_charge), 0)::bigint AS service_charge, coalesce(sum(tax), 0)::bigint AS tax,
            coalesce(sum(total), 0)::bigint AS total, coalesce(sum(refunded), 0)::bigint AS refunded FROM rows`,
    };
  }
}
