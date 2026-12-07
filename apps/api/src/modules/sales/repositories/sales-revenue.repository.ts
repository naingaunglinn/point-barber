import { Injectable } from '@nestjs/common';
import { RefundKind, SaleItemLineType, SaleStatus } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';

// The three grouped statements of `SalesRevenue` (add-pnl design D2 · tasks 2.3 – 2.4 · P7-RULE-17 · CG-DB-09): the
// active lines of FINISHED sales by type, the service charge, tax and count of those sales, and the kind 1 refunds.
// One set of fragments builds `figures` (no GROUP BY, one row) and `byMonth` (`GROUP BY` the month of the business
// date), so the two can differ only if a test is wrong. Never one statement per row, branch or day. Read only; the
// `business_date` columns decide the month, never a cast of `finished_at` (CG-TIME-05).

export interface ScopeFilter {
  /** `'all'` = every branch of this company; otherwise the branch ids. */
  readonly branchIds: readonly string[] | 'all';
  readonly companyId: string;
}

export interface DateRange {
  /** `YYYY-MM-DD`, both included. */
  readonly from: string;
  readonly to: string;
}

/** The sums of one month (`month` set) or of the whole range (`month` null). Whole kyats. */
export interface RevenueRow {
  readonly month: string | null;
  readonly services: bigint;
  readonly products: bigint;
  readonly transport: bigint;
  readonly service_charge: bigint;
  readonly tax: bigint;
  readonly finished_sales: number;
  readonly refunds: bigint;
}

interface ItemRow {
  readonly month: string | null;
  readonly services: bigint;
  readonly products: bigint;
  readonly transport: bigint;
}
interface SaleRow {
  readonly month: string | null;
  readonly service_charge: bigint;
  readonly tax: bigint;
  readonly sales: bigint;
}
interface RefundRow {
  readonly month: string | null;
  readonly refunds: bigint;
}

/** `branch_id` of `alias` inside the scope. `'all'` keeps the leading column of `(branch_id, business_date)` usable. */
export function scopeOf(alias: string, scope: ScopeFilter): Prisma.Sql {
  const column = Prisma.raw(`${alias}.branch_id`);
  return scope.branchIds === 'all'
    ? Prisma.sql`${column} IN (SELECT id FROM branches WHERE company_id = ${scope.companyId}::uuid)`
    : Prisma.sql`${column} = ANY(${[...scope.branchIds]}::uuid[])`;
}

const monthSelect = (alias: string, byMonth: boolean): Prisma.Sql =>
  byMonth
    ? Prisma.sql`to_char(date_trunc('month', ${Prisma.raw(alias)}.business_date), 'YYYY-MM')`
    : Prisma.sql`NULL::text`;

const groupBy = (byMonth: boolean): Prisma.Sql => (byMonth ? Prisma.sql`GROUP BY 1` : Prisma.empty);

@Injectable()
export class SalesRevenueRepository {
  /** The sums of the range: one row, or one row per month that has data when `byMonth`. */
  async rows(
    db: Tx,
    scope: ScopeFilter,
    range: DateRange,
    byMonth: boolean,
  ): Promise<RevenueRow[]> {
    const items = await db.$queryRaw<ItemRow[]>`
      SELECT ${monthSelect('s', byMonth)} AS month,
        COALESCE(SUM(i.line_total_amount) FILTER (WHERE i.line_type = ${SaleItemLineType.SERVICE}), 0)::bigint AS services,
        COALESCE(SUM(i.line_total_amount) FILTER (WHERE i.line_type = ${SaleItemLineType.PRODUCT}), 0)::bigint AS products,
        COALESCE(SUM(i.line_total_amount) FILTER (WHERE i.line_type = ${SaleItemLineType.TRANSPORT_FEE}), 0)::bigint AS transport
      FROM sale_items i
      JOIN sales s ON s.id = i.sale_id
      WHERE s.status = ${SaleStatus.FINISHED} AND i.removed_at IS NULL
        AND s.business_date BETWEEN ${range.from}::date AND ${range.to}::date
        AND ${scopeOf('s', scope)}
      ${groupBy(byMonth)}`;
    const sales = await db.$queryRaw<SaleRow[]>`
      SELECT ${monthSelect('s', byMonth)} AS month,
        COALESCE(SUM(s.service_charge_amount), 0)::bigint AS service_charge,
        COALESCE(SUM(s.tax_amount), 0)::bigint AS tax,
        COUNT(*)::bigint AS sales
      FROM sales s
      WHERE s.status = ${SaleStatus.FINISHED}
        AND s.business_date BETWEEN ${range.from}::date AND ${range.to}::date
        AND ${scopeOf('s', scope)}
      ${groupBy(byMonth)}`;
    const refunds = await db.$queryRaw<RefundRow[]>`
      SELECT ${monthSelect('r', byMonth)} AS month,
        COALESCE(SUM(r.amount), 0)::bigint AS refunds
      FROM refunds r
      WHERE r.kind = ${RefundKind.SALE_REFUND}
        AND r.business_date BETWEEN ${range.from}::date AND ${range.to}::date
        AND ${scopeOf('r', scope)}
      ${groupBy(byMonth)}`;
    return join(items, sales, refunds);
  }
}

/** The three results side by side, one row per month present in any of them (`month` null = one row). */
function join(
  items: readonly ItemRow[],
  sales: readonly SaleRow[],
  refunds: readonly RefundRow[],
): RevenueRow[] {
  const months = new Set<string | null>([
    ...items.map((row) => row.month),
    ...sales.map((row) => row.month),
    ...refunds.map((row) => row.month),
  ]);
  return [...months].map((month) => {
    const item = items.find((row) => row.month === month);
    const sale = sales.find((row) => row.month === month);
    const refund = refunds.find((row) => row.month === month);
    return {
      month,
      services: item?.services ?? 0n,
      products: item?.products ?? 0n,
      transport: item?.transport ?? 0n,
      service_charge: sale?.service_charge ?? 0n,
      tax: sale?.tax ?? 0n,
      finished_sales: Number(sale?.sales ?? 0n),
      refunds: refund?.refunds ?? 0n,
    };
  });
}
