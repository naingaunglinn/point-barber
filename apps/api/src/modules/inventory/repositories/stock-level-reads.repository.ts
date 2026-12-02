import { Injectable } from '@nestjs/common';
import { ProductStatus, StockState, StockTransferStatus, type StockLevelSort } from '@point/shared';
import { z } from 'zod';

import { likeText } from '../../../common/database/like-text.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { LevelsCursor } from '../stock/levels-cursor.js';

// The page of P6.STK.01 (add-stock-levels-usage design D7 · SL3 ★): one statement that gives the filtered
// count and the keyset page of (product, branch) pairs — a pair without a level row is a synthetic row at
// quantity 0. `state` is worked out in SQL as the rank negative 0 · low 1 · ok 2, the same rule as
// `stockState()` (negative below 0, low at or below the effective threshold), so the filter, the sort and
// the total see what the DTO shows.

/** What a read needs of a database handle: the caller's transaction or the read client. */
type Db = Pick<Tx, '$queryRaw'>;

export interface LevelsFilter {
  readonly companyId: string;
  /** One branch: every active product there. Absent: the existing rows of `branchIds` (null = every branch). */
  readonly branchId?: string;
  readonly branchIds: readonly string[] | null;
  readonly categoryId?: string;
  readonly q?: string;
  readonly states?: readonly StockState[];
  readonly sellable?: boolean;
  readonly includeZero: boolean;
  readonly sort: StockLevelSort;
  readonly after?: LevelsCursor;
  readonly take: number;
}

const RANK = { [StockState.NEGATIVE]: 0, [StockState.LOW]: 1, [StockState.OK]: 2 } as const;

const pageRowSchema = z.object({
  total: z.int(),
  product_id: z.uuid().nullable(),
  branch_id: z.uuid().nullable(),
  category_id: z.uuid().nullable(),
  name_mm: z.string().nullable(),
  name_en: z.string().nullable(),
  sku: z.string().nullable(),
  is_sellable: z.boolean().nullable(),
  status: z.int().nullable(),
  archived_at: z.date().nullable(),
  default_low_stock_threshold: z.int().nullable(),
  level_id: z.uuid().nullable(),
  quantity: z.int().nullable(),
  low_stock_threshold: z.int().nullable(),
  low_stock_notified_at: z.date().nullable(),
  updated_at: z.date().nullable(),
  incoming_quantity: z.int().nullable(),
});

/** A row of the page: the product, the level row (null for a synthetic row) and the sum in transit. */
export interface LevelPageRow {
  readonly branch_id: string;
  readonly product: {
    readonly id: string;
    readonly category_id: string;
    readonly name_mm: string;
    readonly name_en: string | null;
    readonly sku: string | null;
    readonly is_sellable: boolean;
    readonly status: number;
    readonly archived_at: Date | null;
    readonly default_low_stock_threshold: number | null;
  };
  readonly level: {
    readonly id: string;
    readonly quantity_on_hand: number;
    readonly low_stock_threshold: number | null;
    readonly low_stock_notified_at: Date | null;
    readonly updated_at: Date;
  } | null;
  readonly incoming_quantity: number;
}

export interface LevelsPage {
  readonly rows: LevelPageRow[];
  readonly total: number;
}

/** The sort key columns of `alias`: the sort's own, then the Myanmar name, branch code and product id (design D7). */
function keyOf(alias: 'f' | 'pg' | 'a', sort: StockLevelSort): Prisma.Sql {
  const a = Prisma.raw(alias);
  const name = Prisma.sql`${a}.name_mm COLLATE "my-x-icu", ${a}.branch_code, ${a}.product_id`;
  switch (sort) {
    case 'name':
      return name;
    case 'quantity':
      return Prisma.sql`${a}.quantity, ${name}`;
    case 'state':
      return Prisma.sql`${a}.state_rank, ${name}`;
  }
}

@Injectable()
export class StockLevelReadsRepository {
  async page(db: Db, filter: LevelsFilter): Promise<LevelsPage> {
    const anchor =
      filter.after === undefined
        ? Prisma.empty
        : Prisma.sql`WHERE (${keyOf('f', filter.sort)}) > (SELECT ${keyOf('a', filter.sort)}
            FROM base a WHERE a.product_id = ${filter.after.product_id}::uuid
              AND a.branch_id = ${filter.after.branch_id}::uuid)`;
    const rows = await db.$queryRaw<unknown[]>`
      WITH raw AS (${this.source(filter)}),
      base AS (
        SELECT raw.*, CASE WHEN raw.quantity < 0 THEN ${RANK[StockState.NEGATIVE]}::int
          WHEN raw.effective_threshold IS NOT NULL AND raw.quantity <= raw.effective_threshold
            THEN ${RANK[StockState.LOW]}::int
          ELSE ${RANK[StockState.OK]}::int END AS state_rank
        FROM raw),
      filtered AS (SELECT * FROM base WHERE ${this.where(filter)})
      SELECT t.total, pg.* FROM (SELECT count(*)::int AS total FROM filtered) t
      LEFT JOIN LATERAL (
        SELECT f.*, coalesce((SELECT sum(i.quantity_sent) FROM stock_transfer_items i
          JOIN stock_transfers tr ON tr.id = i.stock_transfer_id
          WHERE i.product_id = f.product_id AND tr.to_branch_id = f.branch_id
            AND tr.status = ${StockTransferStatus.SENT}), 0)::int AS incoming_quantity
        FROM filtered f ${anchor}
        ORDER BY ${keyOf('f', filter.sort)} LIMIT ${filter.take}
      ) pg ON true
      ORDER BY ${keyOf('pg', filter.sort)}`;
    const parsed = rows.map((row) => pageRowSchema.parse(row));
    const total = parsed[0]?.total ?? 0;
    return { total, rows: parsed.flatMap((row) => this.toRow(row)) };
  }

  /** The pairs before the filters: the product × the branch asked for, or the existing rows in scope. */
  private source(filter: LevelsFilter): Prisma.Sql {
    const columns = Prisma.sql`p.id AS product_id, b.id AS branch_id, b.code AS branch_code, p.category_id,
      p.name_mm, p.name_en, p.sku, p.is_sellable, p.status, p.archived_at, p.default_low_stock_threshold,
      l.id AS level_id, coalesce(l.quantity_on_hand, 0)::int AS quantity, l.low_stock_threshold,
      l.low_stock_notified_at, l.updated_at,
      coalesce(l.low_stock_threshold, p.default_low_stock_threshold) AS effective_threshold`;
    if (filter.branchId !== undefined) {
      return Prisma.sql`SELECT ${columns} FROM products p
        JOIN branches b ON b.id = ${filter.branchId}::uuid AND b.company_id = p.company_id
        LEFT JOIN branch_stock_levels l ON l.product_id = p.id AND l.branch_id = b.id
        WHERE p.company_id = ${filter.companyId}::uuid`;
    }
    const reach =
      filter.branchIds === null
        ? Prisma.empty
        : Prisma.sql`AND b.id = ANY(${[...filter.branchIds]}::uuid[])`;
    return Prisma.sql`SELECT ${columns} FROM branch_stock_levels l
      JOIN products p ON p.id = l.product_id JOIN branches b ON b.id = l.branch_id
      WHERE p.company_id = ${filter.companyId}::uuid ${reach}`;
  }

  /** Non-archived products that are ACTIVE or still hold stock, then the caller's filters (design D7). */
  private where(filter: LevelsFilter): Prisma.Sql {
    const conditions = [
      Prisma.sql`archived_at IS NULL`,
      Prisma.sql`(status = ${ProductStatus.ACTIVE} OR quantity <> 0)`,
    ];
    if (!filter.includeZero) conditions.push(Prisma.sql`quantity <> 0`);
    if (filter.categoryId !== undefined) {
      conditions.push(Prisma.sql`category_id = ${filter.categoryId}::uuid`);
    }
    if (filter.sellable !== undefined) {
      conditions.push(Prisma.sql`is_sellable = ${filter.sellable}::boolean`);
    }
    if (filter.states !== undefined && filter.states.length > 0) {
      const ranks = filter.states.map((state) => RANK[state]);
      conditions.push(Prisma.sql`state_rank = ANY(${ranks}::int[])`);
    }
    const text = filter.q?.trim() ?? '';
    if (text !== '') {
      // `%` and `_` of the text are data, not pattern syntax (CG-SEC-01).
      const pattern = `%${likeText(text)}%`;
      conditions.push(
        Prisma.sql`(name_mm ILIKE ${pattern} OR name_en ILIKE ${pattern} OR sku ILIKE ${pattern})`,
      );
    }
    return Prisma.join(conditions, ' AND ');
  }

  private toRow(row: z.infer<typeof pageRowSchema>): LevelPageRow[] {
    if (
      row.product_id === null ||
      row.branch_id === null ||
      row.category_id === null ||
      row.name_mm === null ||
      row.is_sellable === null ||
      row.status === null ||
      row.quantity === null
    ) {
      return [];
    }
    return [
      {
        branch_id: row.branch_id,
        product: {
          id: row.product_id,
          category_id: row.category_id,
          name_mm: row.name_mm,
          name_en: row.name_en,
          sku: row.sku,
          is_sellable: row.is_sellable,
          status: row.status,
          archived_at: row.archived_at,
          default_low_stock_threshold: row.default_low_stock_threshold,
        },
        level:
          row.level_id === null || row.updated_at === null
            ? null
            : {
                id: row.level_id,
                quantity_on_hand: row.quantity,
                low_stock_threshold: row.low_stock_threshold,
                low_stock_notified_at: row.low_stock_notified_at,
                updated_at: row.updated_at,
              },
        incoming_quantity: row.incoming_quantity ?? 0,
      },
    ];
  }
}
