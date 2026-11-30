import { Injectable } from '@nestjs/common';
import { PurchaseStatus, StockCountStatus, StockTransferStatus } from '@point/shared';
import { z } from 'zod';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';

// What `inventory` reads of its own stock tables (design D1: the levels, the transfers, the purchases and
// the counts are written by #56 – #60; until then a read finds none). One statement per question, so a
// page of products costs one query (design D5), and the archive guard (D6) reads the rows it locks.

/** What a read needs of a database handle: the caller's transaction or the read client. */
type Db = Pick<Tx, '$queryRaw'>;

/** One (product, branch) pair of a stock summary, before `state` is worked out. */
export interface StockPairRow {
  readonly product_id: string;
  readonly branch_id: string;
  readonly quantity_on_hand: number;
  readonly low_stock_threshold: number | null;
  readonly effective_threshold: number | null;
  readonly incoming_quantity: number;
  readonly outgoing_in_transit_quantity: number;
}

const pairSchema = z.object({
  product_id: z.uuid(),
  branch_id: z.uuid(),
  quantity_on_hand: z.int(),
  low_stock_threshold: z.int().nullable(),
  effective_threshold: z.int().nullable(),
  incoming_quantity: z.int(),
  outgoing_in_transit_quantity: z.int(),
});
const sumSchema = z.object({ total: z.int() });
const levelSchema = z.object({ branch_id: z.uuid(), code: z.string(), quantity_on_hand: z.int() });
const documentsSchema = z.object({
  purchases: z.int(),
  transfers: z.int(),
  counts: z.int(),
});

/** The branches of a product that hold stock, in branch-code order (P6.PRD.06 `context.branches`). */
export interface HeldLevel {
  readonly branch_id: string;
  readonly quantity: number;
}

/** The open documents that hold a line of a product (P6.PRD.06 `context`, without the sales). */
export interface OpenDocumentCounts {
  readonly purchases: number;
  readonly transfers: number;
  readonly counts: number;
}

@Injectable()
export class StockReadsRepository {
  /**
   * Every (product, branch) pair of `productIds` × `branchIds` in one statement: the level (0 without a
   * row), the branch override, the effective threshold (override, else the product default) and the sums
   * of the SENT transfers to and from the branch — each a correlated sum, so no join multiplies a row.
   * Ordered by product, then branch code (AD-STK-01).
   */
  async pairs(
    db: Db,
    productIds: readonly string[],
    branchIds: readonly string[],
  ): Promise<StockPairRow[]> {
    if (productIds.length === 0 || branchIds.length === 0) return [];
    const sent = StockTransferStatus.SENT;
    const rows = await db.$queryRaw<unknown[]>`
      SELECT p.id AS product_id, b.id AS branch_id,
        coalesce(l.quantity_on_hand, 0)::int AS quantity_on_hand,
        l.low_stock_threshold,
        coalesce(l.low_stock_threshold, p.default_low_stock_threshold) AS effective_threshold,
        coalesce((SELECT sum(i.quantity_sent) FROM stock_transfer_items i
          JOIN stock_transfers t ON t.id = i.stock_transfer_id
          WHERE i.product_id = p.id AND t.status = ${sent} AND t.to_branch_id = b.id), 0)::int
          AS incoming_quantity,
        coalesce((SELECT sum(i.quantity_sent) FROM stock_transfer_items i
          JOIN stock_transfers t ON t.id = i.stock_transfer_id
          WHERE i.product_id = p.id AND t.status = ${sent} AND t.from_branch_id = b.id), 0)::int
          AS outgoing_in_transit_quantity
      FROM products p CROSS JOIN branches b
      LEFT JOIN branch_stock_levels l ON l.product_id = p.id AND l.branch_id = b.id
      WHERE p.id = ANY(${[...productIds]}::uuid[]) AND b.id = ANY(${[...branchIds]}::uuid[])
      ORDER BY p.id, b.code`;
    return rows.map((row) => pairSchema.parse(row));
  }

  /**
   * P6.PRD.04 `in_transit_quantity`: Σ sent quantity of the SENT transfers of the product whose sending or
   * receiving branch is in `branchIds`; `null` = every branch (the archive guard — design D6).
   */
  async inTransit(
    db: Db,
    productId: string,
    branchIds: readonly string[] | null,
  ): Promise<number> {
    const reach =
      branchIds === null
        ? Prisma.empty
        : Prisma.sql`AND (t.from_branch_id = ANY(${[...branchIds]}::uuid[])
            OR t.to_branch_id = ANY(${[...branchIds]}::uuid[]))`;
    const rows = await db.$queryRaw<unknown[]>`
      SELECT coalesce(sum(i.quantity_sent), 0)::int AS total FROM stock_transfer_items i
      JOIN stock_transfers t ON t.id = i.stock_transfer_id
      WHERE i.product_id = ${productId}::uuid AND t.status = ${StockTransferStatus.SENT} ${reach}`;
    return sumSchema.parse(rows[0]).total;
  }

  /**
   * The product's level rows locked FOR SHARE in `branch_id` order (design D4: a later `StockLedger.post`
   * takes them FOR UPDATE last, so no stock is added between the check and the commit), and the ones that
   * are not 0 — negative stock included — in branch-code order.
   */
  async lockHeldLevels(tx: Tx, productId: string): Promise<HeldLevel[]> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT l.branch_id, b.code, l.quantity_on_hand FROM branch_stock_levels l
      JOIN branches b ON b.id = l.branch_id
      WHERE l.product_id = ${productId}::uuid
      ORDER BY l.branch_id FOR SHARE OF l`;
    return rows
      .map((row) => levelSchema.parse(row))
      .filter((level) => level.quantity_on_hand !== 0)
      .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
      .map((level) => ({ branch_id: level.branch_id, quantity: level.quantity_on_hand }));
  }

  /** DRAFT purchases, DRAFT transfers and IN_PROGRESS counts that hold a line of the product (D6 step 2). */
  async openDocuments(tx: Tx, productId: string): Promise<OpenDocumentCounts> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT
        (SELECT count(DISTINCT pi.purchase_id) FROM purchase_items pi
          JOIN purchases pu ON pu.id = pi.purchase_id
          WHERE pi.product_id = ${productId}::uuid AND pu.status = ${PurchaseStatus.DRAFT})::int
          AS purchases,
        (SELECT count(DISTINCT ti.stock_transfer_id) FROM stock_transfer_items ti
          JOIN stock_transfers tr ON tr.id = ti.stock_transfer_id
          WHERE ti.product_id = ${productId}::uuid AND tr.status = ${StockTransferStatus.DRAFT})::int
          AS transfers,
        (SELECT count(DISTINCT ci.stock_count_id) FROM stock_count_items ci
          JOIN stock_counts sc ON sc.id = ci.stock_count_id
          WHERE ci.product_id = ${productId}::uuid AND sc.status = ${StockCountStatus.IN_PROGRESS})::int
          AS counts`;
    return documentsSchema.parse(rows[0]);
  }
}
