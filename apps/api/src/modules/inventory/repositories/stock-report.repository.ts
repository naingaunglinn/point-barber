import { Injectable } from '@nestjs/common';
import {
  type Mmk,
  MovementType,
  PurchaseStatus,
  type ReportColumn,
  StockCountStatus,
  StockTransferStatus,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { TableSpec } from '../../platform/index.js';

// The statements of report ⑩ Stock (add-reports-operations part B · design D6 · P8-RULE-15 ⑩ · P6-RULE-03 / 04 /
// 06 – 10 / 13 · CG-DB-09): read-only, run inside the report's one REPEATABLE READ snapshot, a fixed number of
// statements whatever the data. Levels, low / negative stock and the sum in transit are as of NOW (OP8 ★ — the
// period does not touch them); movements, usage, write-offs, purchases, transfers and counts are of the period
// (`business_date`, or the Myanmar date of `sent_at` / `received_at` / `posted_at`).

/** What every statement needs: the branches read and the report's filters. */
export interface StockReportFilter {
  readonly branchIds: readonly string[];
  /** Business dates `YYYY-MM-DD`, both ends included. */
  readonly from: string;
  readonly to: string;
  readonly productIds: readonly string[] | undefined;
  readonly categoryIds: readonly string[] | undefined;
  readonly movementTypes: readonly number[] | undefined;
}

/** A named thing of a cell: `{ id, name_mm, name_en }`, or null when the join found none. */
export interface NamedCell {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
}

export interface LevelRow {
  readonly branch: NamedCell;
  readonly product: NamedCell;
  readonly quantity: number;
  readonly threshold: number | null;
}

export interface MovementTypeRow {
  readonly movement_type: number;
  readonly quantity: number;
  readonly movements_count: number;
}

export interface UsageRow {
  readonly employee: NamedCell | null;
  readonly quantity: number;
}

export interface WriteoffRow {
  readonly reason: NamedCell | null;
  readonly quantity: number;
}

export interface PurchaseRow {
  readonly supplier: { readonly id: string; readonly name: string } | null;
  readonly branch: NamedCell;
  readonly lines_count: number;
  readonly quantity: number;
  readonly amount: Mmk;
}

export interface TransferRow {
  readonly from: NamedCell;
  readonly to: NamedCell;
  readonly product: NamedCell;
  readonly sent_at: Date | null;
  readonly received_at: Date | null;
  readonly sent_quantity: number;
  readonly received_quantity: number | null;
  readonly short_quantity: number | null;
  readonly over_quantity: number | null;
  readonly difference_reason: string | null;
  readonly in_transit: boolean;
}

export interface CountRow {
  readonly branch: NamedCell;
  readonly posted_at: Date;
  readonly items_count: number;
  readonly differing_count: number;
  readonly difference_quantity: number;
}

/** The columns of `detail=movements` (P6.STK.03's), the screen's and the export's. */
export const MOVEMENT_COLUMNS: readonly ReportColumn[] = [
  { key: 'occurred_at', type: 'datetime', label_key: 'report.stock.occurred_at' },
  { key: 'branch', type: 'branch', label_key: 'report.stock.branch' },
  { key: 'product', type: 'string', label_key: 'report.stock.product' },
  { key: 'movement_type', type: 'count', label_key: 'report.stock.movement_type' },
  { key: 'quantity', type: 'quantity', label_key: 'report.stock.quantity' },
  { key: 'reference', type: 'string', label_key: 'report.stock.reference' },
  { key: 'reason', type: 'string', label_key: 'report.stock.reason' },
  { key: 'recorded_by', type: 'employee', label_key: 'report.stock.recorded_by' },
];

const MMT_DATE = (column: string): Prisma.Sql =>
  Prisma.sql`(${Prisma.raw(column)} AT TIME ZONE 'Asia/Yangon')::date`;

/** `{ id, name_mm, name_en }` of a joined alias, or null when the join found nothing. */
const cell = (alias: string): Prisma.Sql => {
  const a = Prisma.raw(alias);
  return Prisma.sql`CASE WHEN ${a}.id IS NULL THEN NULL ELSE jsonb_build_object('id', ${a}.id,
    'name_mm', ${a}.name_mm, 'name_en', ${a}.name_en) END`;
};

const inBranches = (column: string, ids: readonly string[]): Prisma.Sql =>
  Prisma.sql`${Prisma.raw(column)} = ANY(${[...ids]}::uuid[])`;

/** The product and category filters on the alias of `products`. */
const productFilters = (f: StockReportFilter): Prisma.Sql => {
  const products =
    f.productIds === undefined || f.productIds.length === 0
      ? Prisma.sql`TRUE`
      : Prisma.sql`p.id = ANY(${[...f.productIds]}::uuid[])`;
  const categories =
    f.categoryIds === undefined || f.categoryIds.length === 0
      ? Prisma.sql`TRUE`
      : Prisma.sql`p.category_id = ANY(${[...f.categoryIds]}::uuid[])`;
  return Prisma.sql`${products} AND ${categories}`;
};

/** The movements of the period at the branches read, for the filters (aliases `m` and `p`). */
const movementWhere = (f: StockReportFilter): Prisma.Sql => {
  const types =
    f.movementTypes === undefined || f.movementTypes.length === 0
      ? Prisma.sql`TRUE`
      : Prisma.sql`m.movement_type = ANY(${[...f.movementTypes]}::int[])`;
  return Prisma.sql`${inBranches('m.branch_id', f.branchIds)}
    AND m.business_date BETWEEN ${f.from}::date AND ${f.to}::date AND ${types} AND ${productFilters(f)}`;
};

/** Set when a count line has no reason of its own: COUNT_ADJUST carries none (R2-19), the line does. */
const REASON_OF_MOVEMENT = Prisma.sql`r.id = CASE WHEN m.movement_type = ${MovementType.COUNT_ADJUST}
  THEN ci.adjustment_reason_id ELSE m.adjustment_reason_id END`;

@Injectable()
export class StockReportRepository {
  /** Every level row at the branches read — archived products left out (P6-RULE-05) — now. */
  levels(db: Tx, f: StockReportFilter): Promise<LevelRow[]> {
    return db.$queryRaw<LevelRow[]>`
      SELECT ${cell('b')} AS branch, ${cell('p')} AS product, l.quantity_on_hand::int AS quantity,
        coalesce(l.low_stock_threshold, p.default_low_stock_threshold)::int AS threshold
      FROM branch_stock_levels l
      JOIN products p ON p.id = l.product_id
      JOIN branches b ON b.id = l.branch_id
      WHERE ${inBranches('l.branch_id', f.branchIds)} AND p.archived_at IS NULL AND ${productFilters(f)}
      ORDER BY b.code, p.name_mm COLLATE "my-x-icu", p.id`;
  }

  /** The low-stock rule of P6-RULE-04 (quantity ≤ threshold; no threshold = never low) over the branches read. */
  async lowStockCount(db: Tx, branchIds: readonly string[]): Promise<number> {
    const rows = await db.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM branch_stock_levels l JOIN products p ON p.id = l.product_id
      WHERE ${inBranches('l.branch_id', branchIds)} AND p.archived_at IS NULL
        AND coalesce(l.low_stock_threshold, p.default_low_stock_threshold) IS NOT NULL
        AND l.quantity_on_hand <= coalesce(l.low_stock_threshold, p.default_low_stock_threshold)`;
    return rows[0]?.n ?? 0;
  }

  /** The sum of the quantity sent on SENT transfers whose sending or receiving branch is read; each line once. */
  async inTransitQuantity(db: Tx, f: StockReportFilter): Promise<number> {
    const rows = await db.$queryRaw<{ n: bigint }[]>`
      SELECT coalesce(sum(i.quantity_sent), 0)::bigint AS n
      FROM stock_transfer_items i
      JOIN stock_transfers t ON t.id = i.stock_transfer_id
      JOIN products p ON p.id = i.product_id
      WHERE t.status = ${StockTransferStatus.SENT}
        AND (${inBranches('t.from_branch_id', f.branchIds)} OR ${inBranches('t.to_branch_id', f.branchIds)})
        AND ${productFilters(f)}`;
    return Number(rows[0]?.n ?? 0n);
  }

  movementsByType(db: Tx, f: StockReportFilter): Promise<MovementTypeRow[]> {
    return db.$queryRaw<MovementTypeRow[]>`
      SELECT m.movement_type::int AS movement_type, sum(m.quantity_delta)::int AS quantity,
        count(*)::int AS movements_count
      FROM stock_movements m JOIN products p ON p.id = m.product_id
      WHERE ${movementWhere(f)}
      GROUP BY m.movement_type ORDER BY m.movement_type`;
  }

  /** USAGE_OUT by the employee of `recorded_by_user_id` (P6-RULE-06), as a positive quantity. */
  usageByBarber(db: Tx, f: StockReportFilter): Promise<UsageRow[]> {
    return db.$queryRaw<UsageRow[]>`
      SELECT ${cell('e')} AS employee, (-sum(m.quantity_delta))::int AS quantity
      FROM stock_movements m
      JOIN products p ON p.id = m.product_id
      LEFT JOIN employees e ON e.user_id = m.recorded_by_user_id
      WHERE ${movementWhere(f)} AND m.movement_type = ${MovementType.USAGE_OUT}
      GROUP BY e.id, e.name_mm, e.name_en ORDER BY quantity DESC, e.name_mm COLLATE "my-x-icu"`;
  }

  /** Negative MANUAL_ADJUST and COUNT_ADJUST by reason (OP9 ★ — the refund write-off is a MANUAL_ADJUST), as positives. */
  writeoffsByReason(db: Tx, f: StockReportFilter): Promise<WriteoffRow[]> {
    return db.$queryRaw<WriteoffRow[]>`
      SELECT ${cell('r')} AS reason, (-sum(m.quantity_delta))::int AS quantity
      FROM stock_movements m
      JOIN products p ON p.id = m.product_id
      LEFT JOIN stock_count_items ci ON ci.id = m.stock_count_item_id
      LEFT JOIN stock_adjustment_reasons r ON ${REASON_OF_MOVEMENT}
      WHERE ${movementWhere(f)}
        AND m.movement_type IN (${MovementType.COUNT_ADJUST}, ${MovementType.MANUAL_ADJUST})
        AND m.quantity_delta < 0
      GROUP BY r.id, r.name_mm, r.name_en ORDER BY quantity DESC, r.name_mm COLLATE "my-x-icu"`;
  }

  /** POSTED purchases by `business_date` (owner OP-M5 = A), lines at the branches read, supplier × branch. */
  purchases(db: Tx, f: StockReportFilter): Promise<PurchaseRow[]> {
    return db.$queryRaw<PurchaseRow[]>`
      SELECT CASE WHEN s.id IS NULL THEN NULL ELSE jsonb_build_object('id', s.id, 'name', s.name) END AS supplier,
        ${cell('b')} AS branch, count(*)::int AS lines_count, sum(pi.quantity)::int AS quantity,
        sum(pi.quantity::bigint * pi.unit_cost_amount)::bigint AS amount
      FROM purchase_items pi
      JOIN purchases pu ON pu.id = pi.purchase_id
      JOIN products p ON p.id = pi.product_id
      JOIN branches b ON b.id = pi.branch_id
      LEFT JOIN suppliers s ON s.id = pu.supplier_id
      WHERE pu.status = ${PurchaseStatus.POSTED}
        AND pu.business_date BETWEEN ${f.from}::date AND ${f.to}::date
        AND ${inBranches('pi.branch_id', f.branchIds)} AND ${productFilters(f)}
      GROUP BY s.id, s.name, b.id, b.code, b.name_mm, b.name_en
      ORDER BY s.name COLLATE "my-x-icu", b.code`;
  }

  /** One row per transfer line SENT or RECEIVED in the period with a sending or receiving branch read. */
  transfers(db: Tx, f: StockReportFilter): Promise<TransferRow[]> {
    const sentOn = MMT_DATE('t.sent_at');
    const receivedOn = MMT_DATE('t.received_at');
    return db.$queryRaw<TransferRow[]>`
      SELECT ${cell('fb')} AS "from", ${cell('tb')} AS "to", ${cell('p')} AS product, t.sent_at, t.received_at,
        i.quantity_sent::int AS sent_quantity, i.quantity_received::int AS received_quantity,
        CASE WHEN i.quantity_received IS NULL THEN NULL
          ELSE greatest(i.quantity_sent - i.quantity_received, 0)::int END AS short_quantity,
        CASE WHEN i.quantity_received IS NULL THEN NULL
          ELSE greatest(i.quantity_received - i.quantity_sent, 0)::int END AS over_quantity,
        i.difference_reason, (t.status = ${StockTransferStatus.SENT}) AS in_transit
      FROM stock_transfer_items i
      JOIN stock_transfers t ON t.id = i.stock_transfer_id
      JOIN products p ON p.id = i.product_id
      JOIN branches fb ON fb.id = t.from_branch_id
      JOIN branches tb ON tb.id = t.to_branch_id
      WHERE t.status IN (${StockTransferStatus.SENT}, ${StockTransferStatus.RECEIVED})
        AND (${inBranches('t.from_branch_id', f.branchIds)} OR ${inBranches('t.to_branch_id', f.branchIds)})
        AND (${sentOn} BETWEEN ${f.from}::date AND ${f.to}::date
          OR ${receivedOn} BETWEEN ${f.from}::date AND ${f.to}::date)
        AND ${productFilters(f)}
      ORDER BY coalesce(t.received_at, t.sent_at) DESC, i.id`;
  }

  /** POSTED counts whose Myanmar posting date is in the period, with the sum of their line differences. */
  counts(db: Tx, f: StockReportFilter): Promise<CountRow[]> {
    return db.$queryRaw<CountRow[]>`
      SELECT ${cell('b')} AS branch, c.posted_at, count(ci.id)::int AS items_count,
        (count(*) FILTER (WHERE ci.difference_quantity <> 0))::int AS differing_count,
        coalesce(sum(ci.difference_quantity), 0)::int AS difference_quantity
      FROM stock_counts c
      JOIN branches b ON b.id = c.branch_id
      JOIN stock_count_items ci ON ci.stock_count_id = c.id
      JOIN products p ON p.id = ci.product_id
      WHERE c.status = ${StockCountStatus.POSTED} AND ${inBranches('c.branch_id', f.branchIds)}
        AND ${MMT_DATE('c.posted_at')} BETWEEN ${f.from}::date AND ${f.to}::date AND ${productFilters(f)}
      GROUP BY c.id, b.id, b.name_mm, b.name_en
      ORDER BY c.posted_at DESC, c.id`;
  }

  /**
   * `detail=movements` (P6.STK.03's columns): every movement of the period at the branches read. The hidden members
   * `sale_item_id` and `refund_item_id` are replaced by the receipt / RF number once the page is read (the port
   * `SalesStockPort` — `StockReport` does it); a purchase shows its invoice reference and a transfer `B1 → B3`.
   */
  movementsSpec(f: StockReportFilter): TableSpec {
    return {
      key: 'movements',
      columns: MOVEMENT_COLUMNS,
      source: Prisma.sql`
        SELECT m.id, m.occurred_at, ${cell('b')} AS branch, ${cell('p')} AS product,
          m.movement_type::int AS movement_type, m.quantity_delta AS quantity,
          CASE WHEN pu.id IS NOT NULL THEN pu.invoice_reference
            WHEN tr.id IS NOT NULL THEN fb.code || ' → ' || tb.code END AS reference,
          ${cell('r')} AS reason, ${cell('e')} AS recorded_by, m.sale_item_id, m.refund_item_id
        FROM stock_movements m
        JOIN products p ON p.id = m.product_id
        JOIN branches b ON b.id = m.branch_id
        LEFT JOIN stock_count_items ci ON ci.id = m.stock_count_item_id
        LEFT JOIN stock_adjustment_reasons r ON ${REASON_OF_MOVEMENT}
        LEFT JOIN employees e ON e.user_id = m.recorded_by_user_id
        LEFT JOIN purchase_items pi ON pi.id = m.purchase_item_id
        LEFT JOIN purchases pu ON pu.id = pi.purchase_id
        LEFT JOIN stock_transfer_items ti ON ti.id = m.stock_transfer_item_id
        LEFT JOIN stock_transfers tr ON tr.id = ti.stock_transfer_id
        LEFT JOIN branches fb ON fb.id = tr.from_branch_id
        LEFT JOIN branches tb ON tb.id = tr.to_branch_id
        WHERE ${movementWhere(f)}`,
      sorts: { occurred_at: { column: 'occurred_at', type: 'timestamptz' } },
      allowed: ['-occurred_at', 'occurred_at'],
    };
  }
}
