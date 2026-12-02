import { Injectable } from '@nestjs/common';
import { StockCountStatus } from '@point/shared';
import { z } from 'zod';

import type { ReadScope } from '../../../common/access/read-scope.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import {
  Prisma,
  type stock_count_items,
  type stock_counts,
} from '../../../generated/prisma/client.js';

// The only code that writes `stock_counts` and `stock_count_items` (add-stock-counts design D1 · D3 · D5 · D10;
// module-map "Table ownership"). Writes run inside the caller's `TransactionRunner.run`; the reads take the
// caller's transaction or the read client. Myanmar order needs the ICU collation `my-x-icu` (AD-L10N-08), which
// Prisma's orderBy cannot name, so the order of the lines and the list are raw SQL.

export type CountRow = stock_counts;

/** A line as stored, without its product. */
export type CountItemRow = stock_count_items;

/** What one entry changes on a line: an omitted member keeps the stored value, null clears it (CN4). */
export interface ItemChange {
  readonly counted_quantity: number | null;
  readonly adjustment_reason_id?: string | null;
  readonly note?: string | null;
}

/** A line added from the shelf. */
export interface NewShelfLine {
  readonly id: string;
  readonly product_id: string;
  readonly expected_quantity: number;
  readonly counted_quantity: number | null;
}

/** A line with its product, the product's category order and the reason it carries. */
export type CountLineRow = Prisma.stock_count_itemsGetPayload<{
  include: { products: true; stock_adjustment_reasons: true };
}>;

/** What a read needs of a database handle: the caller's transaction or the read client. */
type Db = Pick<Tx, '$queryRaw'> & Pick<Tx, 'stock_counts' | 'stock_count_items'>;

/** A candidate line of a new count: the product, its own status and the branch quantity. */
export interface ScopeRow {
  readonly product_id: string;
  readonly status: number;
  readonly expected_quantity: number;
}

export interface NewCount {
  readonly id: string;
  readonly branch_id: string;
  readonly notes: string | null;
  readonly started_by_user_id: string;
  readonly at: Date;
}

export interface NewCountLine {
  readonly id: string;
  readonly product_id: string;
  readonly expected_quantity: number;
}

/** One row of the list: the header members and the aggregates of its lines. */
export interface CountListRow {
  readonly id: string;
  readonly branch_id: string;
  readonly status: number;
  readonly started_at: Date;
  readonly started_by_user_id: string;
  readonly posted_at: Date | null;
  readonly counted: number;
  readonly total: number;
  readonly different: number;
}

export interface CountListFilter {
  readonly scope: ReadScope;
  readonly branchId?: string;
  readonly statuses?: readonly number[];
  /** MMT dates `YYYY-MM-DD`, inclusive. */
  readonly from?: string;
  readonly to?: string;
  /** The id of the last row of the previous page. */
  readonly after?: string;
  /** Rows wanted: the page size + 1. */
  readonly take: number;
}

const listRowSchema = z.object({
  id: z.uuid(),
  branch_id: z.uuid(),
  status: z.int(),
  started_at: z.date(),
  started_by_user_id: z.uuid(),
  posted_at: z.date().nullable(),
  counted: z.int(),
  total: z.int(),
  different: z.int(),
});
const scopeRowSchema = z.object({
  product_id: z.uuid(),
  status: z.int(),
  expected_quantity: z.int(),
});
const idsSchema = z.array(z.object({ id: z.uuid() }));
const totalSchema = z.object({ n: z.int() });

@Injectable()
export class StockCountsRepository {
  find(db: Pick<Tx, 'stock_counts'>, id: string): Promise<CountRow | null> {
    return db.stock_counts.findUnique({ where: { id } });
  }

  /** The count's branch, or null for an unknown id (the access loader). */
  async branchOf(db: Pick<Tx, 'stock_counts'>, id: string): Promise<string | null> {
    const row = await db.stock_counts.findUnique({ where: { id }, select: { branch_id: true } });
    return row?.branch_id ?? null;
  }

  /** The IN_PROGRESS count of the branch (at most one — `stock_counts_one_in_progress`), or null. */
  async inProgressAt(db: Pick<Tx, 'stock_counts'>, branchId: string): Promise<CountRow | null> {
    return db.stock_counts.findFirst({
      where: { branch_id: branchId, status: StockCountStatus.IN_PROGRESS },
    });
  }

  /** How many of these ids are product categories of the company (archived ones count — CN8). */
  categoriesOf(
    db: Pick<Tx, 'product_categories'>,
    companyId: string,
    ids: readonly string[],
  ): Promise<number> {
    return db.product_categories.count({ where: { company_id: companyId, id: { in: [...ids] } } });
  }

  async branchExists(db: Pick<Tx, 'branches'>, id: string): Promise<boolean> {
    return (await db.branches.count({ where: { id } })) === 1;
  }

  /** A new IN_PROGRESS count with its lines (`counted_quantity` null); a second one at the branch violates the index. */
  async insert(tx: Tx, header: NewCount, lines: readonly NewCountLine[]): Promise<void> {
    await tx.stock_counts.create({
      data: {
        id: header.id,
        branch_id: header.branch_id,
        status: StockCountStatus.IN_PROGRESS,
        started_at: header.at,
        started_by_user_id: header.started_by_user_id,
        notes: header.notes,
        created_at: header.at,
        updated_at: header.at,
      },
    });
    await tx.stock_count_items.createMany({
      data: lines.map((line) => ({
        id: line.id,
        stock_count_id: header.id,
        product_id: line.product_id,
        expected_quantity: line.expected_quantity,
        created_at: header.at,
        updated_at: header.at,
      })),
    });
  }

  /**
   * The non-archived products of the company (inside `categoryIds` when there are any) with their quantity at the
   * branch, 0 without a level row, in category `sort_order`, `name_mm` (ICU `my-x-icu`), id order — the one
   * statement of `CountScope.linesFor`. No lock: the quantity is a snapshot (F-P6-07).
   */
  async scopeRows(
    db: Pick<Tx, '$queryRaw'>,
    scope: { companyId: string; branchId: string; categoryIds: readonly string[] },
  ): Promise<ScopeRow[]> {
    const categories =
      scope.categoryIds.length === 0
        ? Prisma.empty
        : Prisma.sql`AND p.category_id = ANY(${[...scope.categoryIds]}::uuid[])`;
    const rows = await db.$queryRaw<unknown[]>`
      SELECT p.id AS product_id, p.status, COALESCE(l.quantity_on_hand, 0)::int AS expected_quantity
      FROM products p
      JOIN product_categories c ON c.id = p.category_id
      LEFT JOIN branch_stock_levels l ON l.product_id = p.id AND l.branch_id = ${scope.branchId}::uuid
      WHERE p.company_id = ${scope.companyId}::uuid AND p.archived_at IS NULL ${categories}
      ORDER BY c.sort_order, p.name_mm COLLATE "my-x-icu", p.id`;
    return rows.map((row) => scopeRowSchema.parse(row));
  }

  /** The count row `FOR UPDATE`, or null for an unknown id — always the first lock of a write (D4 · P6-RULE-02). */
  async lock(tx: Tx, id: string): Promise<CountRow | null> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT id FROM stock_counts WHERE id = ${id}::uuid FOR UPDATE`;
    return rows.length === 0 ? null : this.find(tx, id);
  }

  /** The lines of a count as stored, in no particular order (the checks of a write; the order is `linesOf`). */
  itemsOf(db: Pick<Tx, 'stock_count_items'>, countId: string): Promise<CountItemRow[]> {
    return db.stock_count_items.findMany({ where: { stock_count_id: countId } });
  }

  /** One line's entry: the quantity always, the reason and note only when `change` names them (CN4). */
  async updateItem(tx: Tx, id: string, change: ItemChange, at: Date): Promise<void> {
    await tx.stock_count_items.update({
      where: { id },
      data: {
        counted_quantity: change.counted_quantity,
        ...(change.adjustment_reason_id === undefined
          ? {}
          : { adjustment_reason_id: change.adjustment_reason_id }),
        ...(change.note === undefined ? {} : { note: change.note }),
        updated_at: at,
      },
    });
  }

  /** A product found on the shelf: one more line; a repeat violates the unique (count, product) index. */
  async insertItem(tx: Tx, countId: string, line: NewShelfLine, at: Date): Promise<void> {
    await tx.stock_count_items.create({
      data: {
        id: line.id,
        stock_count_id: countId,
        product_id: line.product_id,
        expected_quantity: line.expected_quantity,
        counted_quantity: line.counted_quantity,
        created_at: at,
        updated_at: at,
      },
    });
  }

  /** The header's edit stamp (R2-11): every entry and add moves it. */
  async touch(tx: Tx, id: string, at: Date): Promise<void> {
    await tx.stock_counts.update({ where: { id }, data: { updated_at: at } });
  }

  /** IN_PROGRESS → POSTED (`stock_counts_status_fields_chk`: posted_at, posted_by). */
  async setPosted(tx: Tx, id: string, by: string, at: Date): Promise<void> {
    await tx.stock_counts.update({
      where: { id },
      data: {
        status: StockCountStatus.POSTED,
        posted_at: at,
        posted_by_user_id: by,
        updated_at: at,
      },
    });
  }

  /** IN_PROGRESS → CANCELLED; the lines stay (D-DAT-05). */
  async setCancelled(tx: Tx, id: string, at: Date): Promise<void> {
    await tx.stock_counts.update({
      where: { id },
      data: { status: StockCountStatus.CANCELLED, cancelled_at: at, updated_at: at },
    });
  }

  /** The company's product with this id, or null (the add refuses an unknown or archived product). */
  product(
    db: Pick<Tx, 'products'>,
    companyId: string,
    id: string,
  ): Promise<{ id: string; archived_at: Date | null } | null> {
    return db.products.findFirst({
      where: { id, company_id: companyId },
      select: { id: true, archived_at: true },
    });
  }

  /** The quantity at the branch now, 0 without a level row — read without a lock: the expected quantity is a snapshot (F-P6-07). */
  async levelQuantity(
    db: Pick<Tx, 'branch_stock_levels'>,
    branchId: string,
    productId: string,
  ): Promise<number> {
    const level = await db.branch_stock_levels.findFirst({
      where: { branch_id: branchId, product_id: productId },
      select: { quantity_on_hand: true },
    });
    return level?.quantity_on_hand ?? 0;
  }

  /** The lines in the order of the entry screen and the review: category `sort_order`, `name_mm`, id (CN3 ★). */
  async linesOf(db: Db, countId: string): Promise<CountLineRow[]> {
    const order = idsSchema.parse(
      await db.$queryRaw<unknown[]>`
        SELECT i.id FROM stock_count_items i
        JOIN products p ON p.id = i.product_id
        JOIN product_categories c ON c.id = p.category_id
        WHERE i.stock_count_id = ${countId}::uuid
        ORDER BY c.sort_order, p.name_mm COLLATE "my-x-icu", p.id`,
    );
    const rows = await db.stock_count_items.findMany({
      where: { stock_count_id: countId },
      include: { products: true, stock_adjustment_reasons: true },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return order.flatMap(({ id }) => {
      const row = byId.get(id);
      return row === undefined ? [] : [row];
    });
  }

  /** The distinct categories of a count's products, in category order (`StockCount.category_ids`). */
  async categoryOrder(db: Db, countId: string): Promise<string[]> {
    const rows = z.array(z.object({ id: z.uuid() })).parse(
      await db.$queryRaw<unknown[]>`
          SELECT c.id FROM product_categories c
          WHERE c.id IN (SELECT p.category_id FROM stock_count_items i
                         JOIN products p ON p.id = i.product_id WHERE i.stock_count_id = ${countId}::uuid)
          ORDER BY c.sort_order, c.id`,
    );
    return rows.map((row) => row.id);
  }

  /** P6.CNT.01 — one page, newest first; progress and difference counts are aggregates of the same statement. */
  async page(db: Db, filter: CountListFilter): Promise<CountListRow[]> {
    const rows = await db.$queryRaw<unknown[]>`
      SELECT c.id, c.branch_id, c.status, c.started_at, c.started_by_user_id, c.posted_at,
             a.counted, a.total, a.different
      FROM stock_counts c
      CROSS JOIN LATERAL (
        SELECT count(*)::int AS total, count(i.counted_quantity)::int AS counted,
               (count(*) FILTER (WHERE i.difference_quantity <> 0))::int AS different
        FROM stock_count_items i WHERE i.stock_count_id = c.id) a
      WHERE ${this.where(filter)} ${this.after(filter)}
      ORDER BY c.started_at DESC, c.id DESC
      LIMIT ${filter.take}`;
    return rows.map((row) => listRowSchema.parse(row));
  }

  /** The `total` of a list: the rows of the filter, ignoring the cursor and the page size. */
  async total(db: Db, filter: CountListFilter): Promise<number> {
    const rows = await db.$queryRaw<unknown[]>`
      SELECT count(*)::int AS n FROM stock_counts c WHERE ${this.where(filter)}`;
    return totalSchema.parse(rows[0]).n;
  }

  private where(filter: CountListFilter): Prisma.Sql {
    const conditions = [Prisma.sql`true`];
    if (filter.scope !== 'all') {
      conditions.push(Prisma.sql`c.branch_id = ANY(${[...filter.scope]}::uuid[])`);
    }
    if (filter.branchId !== undefined) {
      conditions.push(Prisma.sql`c.branch_id = ${filter.branchId}::uuid`);
    }
    if (filter.statuses !== undefined && filter.statuses.length > 0) {
      conditions.push(Prisma.sql`c.status = ANY(${[...filter.statuses]}::smallint[])`);
    }
    // The MMT date of `started_at` (CG-TIME-02).
    const day = Prisma.sql`(c.started_at AT TIME ZONE 'Asia/Yangon')::date`;
    if (filter.from !== undefined) conditions.push(Prisma.sql`${day} >= ${filter.from}::date`);
    if (filter.to !== undefined) conditions.push(Prisma.sql`${day} <= ${filter.to}::date`);
    return Prisma.join(conditions, ' AND ');
  }

  /** The rows after the cursor row; its keys come from the same statement, so `started_at` keeps its microseconds. */
  private after(filter: CountListFilter): Prisma.Sql {
    if (filter.after === undefined) return Prisma.empty;
    return Prisma.sql`AND EXISTS (
      SELECT 1 FROM stock_counts a WHERE a.id = ${filter.after}::uuid
        AND (c.started_at < a.started_at OR (c.started_at = a.started_at AND c.id < a.id)))`;
  }
}
