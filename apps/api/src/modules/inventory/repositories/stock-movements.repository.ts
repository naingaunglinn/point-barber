import { Injectable } from '@nestjs/common';
import { MovementType, type StockMovementSort } from '@point/shared';
import { z } from 'zod';

import { PrismaService } from '../../../common/database/prisma.service.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { MovementRow, ProductRow, ReasonRow } from './stock-reads.repository.js';

// Reads of `stock_movements` (add-stock-levels-usage design D7): the branch of one movement for the access
// guard's loader, the page of P6.STK.03 / 04 / 06 with the balance after each row, and the lookup of
// P4.REQ.01. The page is chosen first (filters, keyset, limit); only then does one LATERAL sum per page row
// give `balance_after` (CG-PERF-02 — no window over every movement in scope), and the joins that name each
// reference, reason and product run on the page rows only.

/** What a read needs of a database handle: the caller's transaction or the read client. */
type Db = Pick<Tx, '$queryRaw'>;

export interface MovementsFilter {
  /** One movement (P6.STK.04). */
  readonly id?: string;
  /** The branches the caller reads; `null` = every branch. */
  readonly branchIds: readonly string[] | null;
  readonly branchId?: string;
  readonly productId?: string;
  readonly types?: readonly number[];
  /** Business dates `YYYY-MM-DD`, both ends included. */
  readonly from?: string;
  readonly to?: string;
  readonly recordedBy?: string;
  readonly sort: StockMovementSort;
  /** The id of the last movement of the previous page. */
  readonly after?: string;
  readonly take: number;
}

/** The document a movement came from, as far as `inventory` can name it (sales and refunds go through the port). */
export type MovementSource =
  | {
      readonly type: 'purchase';
      readonly id: string;
      readonly item_id: string;
      readonly label: string | null;
    }
  | {
      readonly type: 'transfer';
      readonly id: string;
      readonly item_id: string;
      readonly label: string;
    }
  | { readonly type: 'count'; readonly id: string; readonly item_id: string; readonly label: null }
  | { readonly type: 'sale'; readonly item_id: string }
  | { readonly type: 'refund'; readonly item_id: string };

export interface MovementPageRow {
  readonly movement: MovementRow;
  readonly product: ProductRow;
  readonly reason: ReasonRow | null;
  readonly balance_after: number;
  readonly source: MovementSource | null;
}

export interface MovementsPage {
  readonly rows: MovementPageRow[];
  readonly total: number;
}

const nullableUuid = z.uuid().nullable();
const rowSchema = z.object({
  total: z.int(),
  id: nullableUuid,
  client_request_id: z.string().nullable(),
  branch_id: nullableUuid,
  product_id: nullableUuid,
  movement_type: z.int().nullable(),
  quantity_delta: z.int().nullable(),
  adjustment_reason_id: nullableUuid,
  note: z.string().nullable(),
  occurred_at: z.date().nullable(),
  business_date: z.date().nullable(),
  recorded_by_user_id: nullableUuid,
  created_at: z.date().nullable(),
  purchase_item_id: nullableUuid,
  stock_transfer_item_id: nullableUuid,
  sale_item_id: nullableUuid,
  refund_item_id: nullableUuid,
  stock_count_item_id: nullableUuid,
  balance_after: z.int().nullable(),
  product_category_id: nullableUuid,
  product_name_mm: z.string().nullable(),
  product_name_en: z.string().nullable(),
  product_sku: z.string().nullable(),
  product_is_sellable: z.boolean().nullable(),
  product_status: z.int().nullable(),
  product_archived_at: z.date().nullable(),
  product_default_threshold: z.int().nullable(),
  reason_id: nullableUuid,
  reason_name_mm: z.string().nullable(),
  reason_name_en: z.string().nullable(),
  reason_status: z.int().nullable(),
  purchase_id: nullableUuid,
  purchase_reference: z.string().nullable(),
  transfer_id: nullableUuid,
  transfer_from_code: z.string().nullable(),
  transfer_to_code: z.string().nullable(),
  count_id: nullableUuid,
});
type PageRow = z.infer<typeof rowSchema>;

@Injectable()
export class StockMovementsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The branch of the movement, or null when there is none. */
  async branchOf(
    id: string,
    db: Pick<Tx, 'stock_movements'> = this.prisma,
  ): Promise<string | null> {
    const row = await db.stock_movements.findUnique({ where: { id }, select: { branch_id: true } });
    return row?.branch_id ?? null;
  }

  /** The caller's usage or manual-adjustment movement saved under `key` (P4.REQ.01). */
  async findOwnByRequestId(
    db: Pick<Tx, 'stock_movements'>,
    userId: string,
    key: string,
  ): Promise<{ id: string; branch_id: string } | null> {
    return db.stock_movements.findFirst({
      where: {
        client_request_id: key,
        recorded_by_user_id: userId,
        movement_type: { in: [MovementType.USAGE_OUT, MovementType.MANUAL_ADJUST] },
      },
      select: { id: true, branch_id: true },
    });
  }

  /**
   * The page of movements in `filter.sort` (`occurred_at`, `id`) with `total` = the rows of the filter. One
   * statement: the filtered set, the keyset page, then on those rows only the balance sum and the names.
   */
  async page(db: Db, filter: MovementsFilter): Promise<MovementsPage> {
    const descending = filter.sort === '-occurred_at';
    const pageOrder = descending
      ? Prisma.sql`f.occurred_at DESC, f.id DESC`
      : Prisma.sql`f.occurred_at, f.id`;
    const after =
      filter.after === undefined
        ? Prisma.empty
        : Prisma.sql`WHERE (f.occurred_at, f.id) ${descending ? Prisma.raw('<') : Prisma.raw('>')}
            (SELECT a.occurred_at, a.id FROM stock_movements a WHERE a.id = ${filter.after}::uuid)`;
    const rows = await db.$queryRaw<unknown[]>`
      WITH f AS (SELECT m.* FROM stock_movements m WHERE ${this.where(filter)})
      SELECT t.total, pg.* FROM (SELECT count(*)::int AS total FROM f) t
      LEFT JOIN LATERAL (
        SELECT x.id, x.client_request_id, x.branch_id, x.product_id, x.movement_type, x.quantity_delta,
          x.adjustment_reason_id, x.note, x.occurred_at, x.business_date, x.recorded_by_user_id, x.created_at,
          x.purchase_item_id, x.stock_transfer_item_id, x.sale_item_id, x.refund_item_id, x.stock_count_item_id,
          (SELECT coalesce(sum(s.quantity_delta), 0)::int FROM stock_movements s
            WHERE s.branch_id = x.branch_id AND s.product_id = x.product_id
              AND (s.occurred_at, s.id) <= (x.occurred_at, x.id)) AS balance_after,
          p.category_id AS product_category_id, p.name_mm AS product_name_mm, p.name_en AS product_name_en,
          p.sku AS product_sku, p.is_sellable AS product_is_sellable, p.status AS product_status,
          p.archived_at AS product_archived_at, p.default_low_stock_threshold AS product_default_threshold,
          r.id AS reason_id, r.name_mm AS reason_name_mm, r.name_en AS reason_name_en, r.status AS reason_status,
          pu.id AS purchase_id, pu.invoice_reference AS purchase_reference,
          tr.id AS transfer_id, fb.code AS transfer_from_code, tb.code AS transfer_to_code,
          ci.stock_count_id AS count_id
        FROM (SELECT f.* FROM f ${after} ORDER BY ${pageOrder} LIMIT ${filter.take}) x
        JOIN products p ON p.id = x.product_id
        LEFT JOIN stock_count_items ci ON ci.id = x.stock_count_item_id
        LEFT JOIN stock_adjustment_reasons r
          ON r.id = coalesce(x.adjustment_reason_id, ci.adjustment_reason_id)
        LEFT JOIN purchase_items pi ON pi.id = x.purchase_item_id
        LEFT JOIN purchases pu ON pu.id = pi.purchase_id
        LEFT JOIN stock_transfer_items ti ON ti.id = x.stock_transfer_item_id
        LEFT JOIN stock_transfers tr ON tr.id = ti.stock_transfer_id
        LEFT JOIN branches fb ON fb.id = tr.from_branch_id
        LEFT JOIN branches tb ON tb.id = tr.to_branch_id
      ) pg ON true
      ORDER BY ${descending ? Prisma.sql`pg.occurred_at DESC, pg.id DESC` : Prisma.sql`pg.occurred_at, pg.id`}`;
    const parsed = rows.map((row) => rowSchema.parse(row));
    return { total: parsed[0]?.total ?? 0, rows: parsed.flatMap((row) => this.toRow(row)) };
  }

  /** The id of the newest usage of each product the user used at the branch, newest first (picker `recent`). */
  async recentUsageProducts(
    db: Db,
    userId: string,
    branchId: string,
    limit: number,
  ): Promise<string[]> {
    const rows = await db.$queryRaw<unknown[]>`
      SELECT product_id FROM stock_movements
      WHERE recorded_by_user_id = ${userId}::uuid AND branch_id = ${branchId}::uuid
        AND movement_type = ${MovementType.USAGE_OUT}
      GROUP BY product_id ORDER BY max(occurred_at) DESC, max(id::text) DESC LIMIT ${limit}`;
    return rows.map((row) => z.object({ product_id: z.uuid() }).parse(row).product_id);
  }

  private where(filter: MovementsFilter): Prisma.Sql {
    const conditions = [Prisma.sql`TRUE`];
    if (filter.id !== undefined) conditions.push(Prisma.sql`m.id = ${filter.id}::uuid`);
    if (filter.branchIds !== null) {
      conditions.push(Prisma.sql`m.branch_id = ANY(${[...filter.branchIds]}::uuid[])`);
    }
    if (filter.branchId !== undefined) {
      conditions.push(Prisma.sql`m.branch_id = ${filter.branchId}::uuid`);
    }
    if (filter.productId !== undefined) {
      conditions.push(Prisma.sql`m.product_id = ${filter.productId}::uuid`);
    }
    if (filter.types !== undefined && filter.types.length > 0) {
      conditions.push(Prisma.sql`m.movement_type = ANY(${[...filter.types]}::smallint[])`);
    }
    if (filter.from !== undefined) {
      conditions.push(Prisma.sql`m.business_date >= ${filter.from}::date`);
    }
    if (filter.to !== undefined) conditions.push(Prisma.sql`m.business_date <= ${filter.to}::date`);
    if (filter.recordedBy !== undefined) {
      conditions.push(Prisma.sql`m.recorded_by_user_id = ${filter.recordedBy}::uuid`);
    }
    return Prisma.join(conditions, ' AND ');
  }

  private toRow(row: PageRow): MovementPageRow[] {
    if (
      row.id === null ||
      row.branch_id === null ||
      row.product_id === null ||
      row.movement_type === null ||
      row.quantity_delta === null ||
      row.occurred_at === null ||
      row.business_date === null ||
      row.recorded_by_user_id === null ||
      row.created_at === null ||
      row.balance_after === null ||
      row.product_category_id === null ||
      row.product_name_mm === null ||
      row.product_is_sellable === null ||
      row.product_status === null
    ) {
      return [];
    }
    const reason =
      row.reason_id === null || row.reason_name_mm === null || row.reason_status === null
        ? null
        : {
            id: row.reason_id,
            name_mm: row.reason_name_mm,
            name_en: row.reason_name_en,
            status: row.reason_status,
          };
    return [
      {
        movement: {
          id: row.id,
          client_request_id: row.client_request_id,
          branch_id: row.branch_id,
          product_id: row.product_id,
          movement_type: row.movement_type,
          quantity_delta: row.quantity_delta,
          adjustment_reason_id: row.adjustment_reason_id,
          note: row.note,
          occurred_at: row.occurred_at,
          business_date: row.business_date,
          recorded_by_user_id: row.recorded_by_user_id,
          created_at: row.created_at,
        },
        product: {
          id: row.product_id,
          category_id: row.product_category_id,
          name_mm: row.product_name_mm,
          name_en: row.product_name_en,
          sku: row.product_sku,
          is_sellable: row.product_is_sellable,
          status: row.product_status,
          archived_at: row.product_archived_at,
          default_low_stock_threshold: row.product_default_threshold,
        },
        reason,
        balance_after: row.balance_after,
        source: this.sourceOf(row),
      },
    ];
  }

  private sourceOf(row: PageRow): MovementSource | null {
    if (row.purchase_item_id !== null && row.purchase_id !== null) {
      return {
        type: 'purchase',
        id: row.purchase_id,
        item_id: row.purchase_item_id,
        label: row.purchase_reference,
      };
    }
    if (row.stock_transfer_item_id !== null && row.transfer_id !== null) {
      return {
        type: 'transfer',
        id: row.transfer_id,
        item_id: row.stock_transfer_item_id,
        label: `${row.transfer_from_code ?? ''} → ${row.transfer_to_code ?? ''}`,
      };
    }
    if (row.stock_count_item_id !== null && row.count_id !== null) {
      return { type: 'count', id: row.count_id, item_id: row.stock_count_item_id, label: null };
    }
    if (row.sale_item_id !== null) return { type: 'sale', item_id: row.sale_item_id };
    if (row.refund_item_id !== null) return { type: 'refund', item_id: row.refund_item_id };
    return null;
  }
}
