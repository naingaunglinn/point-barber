import { Injectable } from '@nestjs/common';
import { RefundKind, SaleItemLineType, SaleStatus } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { type DateRange, type ScopeFilter, scopeOf } from './sales-revenue.repository.js';

// The grouped statements of `SalesRevenue.breakdown` and the extras of report ① (add-reports-sales tasks 3.2 – 3.4 ·
// design D7 · P8-RULE-15 ① · add-pnl D2 · owner RS-M2 = A · CG-DB-09). They are built from the fragments of
// `sales-revenue.repository.ts` (`scopeOf`, `ScopeFilter`, `DateRange`) and keep its predicates: FINISHED sales by
// `business_date`, active lines net of the line discount (`line_total_amount`), kind 1 refunds on the refund's own
// business date, tax in no revenue member. Read only; a fixed number of statements whatever the data
// (a sale-level grouping 4, a line-level grouping 2, `none` 3 or 4, labels 1).

export type RevenueGroup =
  'day' | 'week' | 'month' | 'branch' | 'category' | 'service' | 'product' | 'none';

/** Groupings by a sale's own date or branch carry the sale-level members (service charge, tax). */
export const SALE_LEVEL_GROUPS: readonly RevenueGroup[] = [
  'day',
  'week',
  'month',
  'branch',
  'none',
];

/** The line filters of report ① (owner RS-M2 = A): within one filter any value, between filters all of them. */
export interface LineFilter {
  readonly categoryIds?: readonly string[] | undefined;
  readonly serviceIds?: readonly string[] | undefined;
  readonly productIds?: readonly string[] | undefined;
  readonly lineTypes?: readonly number[] | undefined;
}

const some = (values: readonly unknown[] | undefined): boolean => (values?.length ?? 0) > 0;

export const isLineFiltered = (lines: LineFilter | undefined): boolean =>
  lines !== undefined &&
  (some(lines.categoryIds) ||
    some(lines.serviceIds) ||
    some(lines.productIds) ||
    some(lines.lineTypes));

/** The lines that match, over the aliases `i` (sale_items), `sv` (services) and `pr` (products); TRUE without a filter. */
export function lineMatch(lines: LineFilter | undefined): Prisma.Sql {
  if (lines === undefined || !isLineFiltered(lines)) return Prisma.sql`TRUE`;
  const parts: Prisma.Sql[] = [];
  if (some(lines.lineTypes)) {
    parts.push(Prisma.sql`i.line_type = ANY(${[...(lines.lineTypes ?? [])]}::int[])`);
  }
  if (some(lines.serviceIds)) {
    parts.push(Prisma.sql`i.service_id = ANY(${[...(lines.serviceIds ?? [])]}::uuid[])`);
  }
  if (some(lines.productIds)) {
    parts.push(Prisma.sql`i.product_id = ANY(${[...(lines.productIds ?? [])]}::uuid[])`);
  }
  if (some(lines.categoryIds)) {
    parts.push(
      Prisma.sql`COALESCE(sv.category_id, pr.category_id) = ANY(${[...(lines.categoryIds ?? [])]}::uuid[])`,
    );
  }
  return Prisma.join(parts, ' AND ');
}

const between = (alias: string, range: DateRange): Prisma.Sql =>
  Prisma.sql`${Prisma.raw(`${alias}.business_date`)} BETWEEN ${range.from}::date AND ${range.to}::date`;

/** The group key of a sale-level grouping, over a table with `business_date` and `branch_id` under `alias`. */
function saleKey(group: RevenueGroup, alias: string): Prisma.Sql {
  const date = Prisma.raw(`${alias}.business_date`);
  switch (group) {
    case 'day':
      return Prisma.sql`to_char(${date}, 'YYYY-MM-DD')`;
    case 'week':
      // ISO Monday of the week, cast first so the truncation never meets a time zone (reading 14).
      return Prisma.sql`to_char(date_trunc('week', ${date}::timestamp), 'YYYY-MM-DD')`;
    case 'month':
      return Prisma.sql`to_char(date_trunc('month', ${date}), 'YYYY-MM')`;
    case 'branch':
      return Prisma.sql`${Prisma.raw(`${alias}.branch_id`)}::text`;
    default:
      return Prisma.sql`NULL::text`;
  }
}

/** The group key of a line-level grouping over `i`, `sv`, `pr`; a line with no key (transport) is in no row. */
function lineKey(group: RevenueGroup): Prisma.Sql {
  switch (group) {
    case 'service':
      return Prisma.sql`CASE WHEN i.line_type = ${SaleItemLineType.SERVICE} THEN i.service_id::text END`;
    case 'product':
      return Prisma.sql`CASE WHEN i.line_type = ${SaleItemLineType.PRODUCT} THEN i.product_id::text END`;
    case 'category':
      return Prisma.sql`COALESCE(sv.category_id, pr.category_id)::text`;
    default:
      return Prisma.sql`NULL::text`;
  }
}

const isSaleLevel = (group: RevenueGroup): boolean => SALE_LEVEL_GROUPS.includes(group);
// `none` groups by a constant NULL key too, so GROUPING(gk) is legal; its keyed row is ignored, the total row is the answer.
const sets = (): Prisma.Sql => Prisma.sql`GROUPING SETS ((gk), ())`;

/** One grouped row; `key` is null on the total row. */
interface Keyed {
  readonly key: string | null;
  readonly is_total: boolean;
}
export interface LinesRow extends Keyed {
  readonly services: bigint;
  readonly products: bigint;
  readonly transport: bigint;
  readonly discount: bigint;
  readonly sales: bigint;
  readonly visits: bigint;
}
export interface SalesLevelRow extends Keyed {
  readonly service_charge: bigint;
  readonly tax: bigint;
  readonly discount: bigint;
  readonly sales: bigint;
  readonly visits: bigint;
}
export interface RefundRow extends Keyed {
  readonly amount: bigint;
}
export interface GroupLabel {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
}

export interface SaleExtras {
  readonly discount: bigint;
  readonly visits: bigint;
  /** Σ refunded amount of SERVICE lines on the refund date (positive). */
  readonly service_refunds: bigint;
}

@Injectable()
export class SalesRevenueBreakdownRepository {
  /** Line amounts by type net of the line discount, with the sales and visits that hold a matching line. */
  lines(
    db: Tx,
    scope: ScopeFilter,
    range: DateRange,
    group: RevenueGroup,
    lines: LineFilter | undefined,
  ): Promise<LinesRow[]> {
    const key = isSaleLevel(group) ? saleKey(group, 's') : lineKey(group);
    return db.$queryRaw<LinesRow[]>`
      WITH l AS (
        SELECT ${key} AS gk, s.id AS sale_id, s.visit_id, i.line_type, i.line_total_amount, i.line_discount_amount
        FROM sale_items i
        JOIN sales s ON s.id = i.sale_id
        LEFT JOIN services sv ON sv.id = i.service_id
        LEFT JOIN products pr ON pr.id = i.product_id
        WHERE s.status = ${SaleStatus.FINISHED} AND i.removed_at IS NULL
          AND ${between('s', range)} AND ${scopeOf('s', scope)} AND ${lineMatch(lines)}
      )
      SELECT gk AS key, GROUPING(gk) = 1 AS is_total,
        COALESCE(SUM(line_total_amount) FILTER (WHERE line_type = ${SaleItemLineType.SERVICE}), 0)::bigint AS services,
        COALESCE(SUM(line_total_amount) FILTER (WHERE line_type = ${SaleItemLineType.PRODUCT}), 0)::bigint AS products,
        COALESCE(SUM(line_total_amount) FILTER (WHERE line_type = ${SaleItemLineType.TRANSPORT_FEE}), 0)::bigint AS transport,
        COALESCE(SUM(line_discount_amount), 0)::bigint AS discount,
        COUNT(DISTINCT sale_id)::bigint AS sales,
        COUNT(DISTINCT visit_id)::bigint AS visits
      FROM l
      ${isSaleLevel(group) ? Prisma.empty : Prisma.sql`WHERE gk IS NOT NULL`}
      GROUP BY ${sets()}`;
  }

  /** Service charge, tax, discount and the counts of the FINISHED sales (no line filter; sale-level groupings). */
  sales(
    db: Tx,
    scope: ScopeFilter,
    range: DateRange,
    group: RevenueGroup,
  ): Promise<SalesLevelRow[]> {
    return db.$queryRaw<SalesLevelRow[]>`
      WITH x AS (
        SELECT ${saleKey(group, 's')} AS gk, s.id, s.visit_id, s.service_charge_amount, s.tax_amount, s.discount_amount
        FROM sales s
        WHERE s.status = ${SaleStatus.FINISHED} AND ${between('s', range)} AND ${scopeOf('s', scope)}
      )
      SELECT gk AS key, GROUPING(gk) = 1 AS is_total,
        COALESCE(SUM(service_charge_amount), 0)::bigint AS service_charge,
        COALESCE(SUM(tax_amount), 0)::bigint AS tax,
        COALESCE(SUM(discount_amount), 0)::bigint AS discount,
        COUNT(*)::bigint AS sales,
        COUNT(DISTINCT visit_id)::bigint AS visits
      FROM x
      GROUP BY ${sets()}`;
  }

  /**
   * Kind 1 refunds on the refund's business date. Without a line filter and by a sale-level key the refund rows
   * themselves (Σ `refunds.amount`, as `SalesRevenue.figures`); otherwise the refund items of the matching lines
   * (owner RS-M2 = A), by the refund's key or, for a line-level grouping, by the line's key.
   */
  refunds(
    db: Tx,
    scope: ScopeFilter,
    range: DateRange,
    group: RevenueGroup,
    lines: LineFilter | undefined,
  ): Promise<RefundRow[]> {
    if (isSaleLevel(group) && !isLineFiltered(lines)) {
      return db.$queryRaw<RefundRow[]>`
        WITH x AS (
          SELECT ${saleKey(group, 'r')} AS gk, r.amount
          FROM refunds r
          WHERE r.kind = ${RefundKind.SALE_REFUND} AND ${between('r', range)} AND ${scopeOf('r', scope)}
        )
        SELECT gk AS key, GROUPING(gk) = 1 AS is_total, COALESCE(SUM(amount), 0)::bigint AS amount
        FROM x GROUP BY ${sets()}`;
    }
    return this.refundItems(db, scope, range, group, lines, false);
  }

  /** Refunded amounts of the matching SERVICE lines by the refund's key (the service revenue of the average). */
  serviceRefunds(
    db: Tx,
    scope: ScopeFilter,
    range: DateRange,
    group: RevenueGroup,
    lines: LineFilter | undefined,
  ): Promise<RefundRow[]> {
    return this.refundItems(db, scope, range, group, lines, true);
  }

  private refundItems(
    db: Tx,
    scope: ScopeFilter,
    range: DateRange,
    group: RevenueGroup,
    lines: LineFilter | undefined,
    serviceOnly: boolean,
  ): Promise<RefundRow[]> {
    const key = isSaleLevel(group) ? saleKey(group, 'r') : lineKey(group);
    return db.$queryRaw<RefundRow[]>`
      WITH x AS (
        SELECT ${key} AS gk, ri.amount
        FROM refund_items ri
        JOIN refunds r ON r.id = ri.refund_id
        JOIN sale_items i ON i.id = ri.sale_item_id
        LEFT JOIN services sv ON sv.id = i.service_id
        LEFT JOIN products pr ON pr.id = i.product_id
        WHERE r.kind = ${RefundKind.SALE_REFUND} AND ${between('r', range)} AND ${scopeOf('r', scope)}
          AND ${lineMatch(lines)}
          AND ${serviceOnly ? Prisma.sql`i.line_type = ${SaleItemLineType.SERVICE}` : Prisma.sql`TRUE`}
      )
      SELECT gk AS key, GROUPING(gk) = 1 AS is_total, COALESCE(SUM(amount), 0)::bigint AS amount
      FROM x
      ${isSaleLevel(group) ? Prisma.empty : Prisma.sql`WHERE gk IS NOT NULL`}
      GROUP BY ${sets()}`;
  }

  /** The discount, the visits and the refunded service lines that `SalesRevenue.figures` does not carry (design D7). */
  async extras(db: Tx, scope: ScopeFilter, range: DateRange): Promise<SaleExtras> {
    const rows = await db.$queryRaw<SaleExtras[]>`
      SELECT COALESCE(SUM(s.discount_amount), 0)::bigint AS discount,
        COUNT(DISTINCT s.visit_id)::bigint AS visits,
        (SELECT COALESCE(SUM(ri.amount), 0)
           FROM refund_items ri
           JOIN refunds r ON r.id = ri.refund_id
           JOIN sale_items i ON i.id = ri.sale_item_id
          WHERE r.kind = ${RefundKind.SALE_REFUND} AND ${between('r', range)} AND ${scopeOf('r', scope)}
            AND i.line_type = ${SaleItemLineType.SERVICE})::bigint AS service_refunds
      FROM sales s
      WHERE s.status = ${SaleStatus.FINISHED} AND ${between('s', range)} AND ${scopeOf('s', scope)}`;
    return rows[0] ?? { discount: 0n, visits: 0n, service_refunds: 0n };
  }

  /** The names of the grouped things (a branch, a category, a service or a product), one statement. */
  labels(db: Tx, group: RevenueGroup, ids: readonly string[]): Promise<GroupLabel[]> {
    if (ids.length === 0) return Promise.resolve([]);
    const list = [...ids];
    switch (group) {
      case 'branch':
        return db.$queryRaw<GroupLabel[]>`
          SELECT id::text AS id, name_mm, name_en FROM branches WHERE id = ANY(${list}::uuid[])`;
      case 'service':
        return db.$queryRaw<GroupLabel[]>`
          SELECT id::text AS id, name_mm, name_en FROM services WHERE id = ANY(${list}::uuid[])`;
      case 'product':
        return db.$queryRaw<GroupLabel[]>`
          SELECT id::text AS id, name_mm, name_en FROM products WHERE id = ANY(${list}::uuid[])`;
      case 'category':
        return db.$queryRaw<GroupLabel[]>`
          SELECT id::text AS id, name_mm, name_en FROM service_categories WHERE id = ANY(${list}::uuid[])
          UNION ALL
          SELECT id::text AS id, name_mm, name_en FROM product_categories WHERE id = ANY(${list}::uuid[])`;
      default:
        return Promise.resolve([]);
    }
  }
}
