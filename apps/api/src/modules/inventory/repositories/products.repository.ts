import { Injectable } from '@nestjs/common';
import { type ProductSort, ProductStatus } from '@point/shared';
import { z } from 'zod';

import { likeText } from '../../../common/database/like-text.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';

// The only writer of `products` (ADR-001 rule 1 · add-product-catalogue design D1 / D4 / D5). The list
// and the detail read with the read client or the caller's transaction; locks and writes take the
// caller's transaction. The list is raw SQL: Myanmar order needs the ICU collation `my-x-icu`
// (AD-L10N-08), which Prisma's orderBy cannot name.

/** A stored product with its category's names (the detail's `category`). */
export interface ProductRow {
  readonly id: string;
  readonly category_id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly sku: string | null;
  readonly is_sellable: boolean;
  /** Whole MMK (D-PLT-04). */
  readonly sell_price_amount: bigint | null;
  readonly default_low_stock_threshold: number | null;
  /** `products_status_chk`: 0 INACTIVE · 1 ACTIVE. */
  readonly status: number;
  readonly archived_at: Date | null;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly category_name_mm: string;
  readonly category_name_en: string | null;
}

/** What a read needs of a database handle: the caller's transaction or the read client. */
type Db = Pick<Tx, '$queryRaw'>;

const COLUMNS = Prisma.sql`p.id, p.category_id, p.name_mm, p.name_en, p.sku, p.is_sellable,
  p.sell_price_amount, p.default_low_stock_threshold, p.status, p.archived_at, p.created_at, p.updated_at,
  c.name_mm AS category_name_mm, c.name_en AS category_name_en`;
const FROM = Prisma.sql`products p JOIN product_categories c ON c.id = p.category_id`;

const rowSchema = z.object({
  id: z.uuid(),
  category_id: z.uuid(),
  name_mm: z.string(),
  name_en: z.string().nullable(),
  sku: z.string().nullable(),
  is_sellable: z.boolean(),
  sell_price_amount: z.bigint().nullable(),
  default_low_stock_threshold: z.int().nullable(),
  status: z.int(),
  archived_at: z.date().nullable(),
  created_at: z.date(),
  updated_at: z.date(),
  category_name_mm: z.string(),
  category_name_en: z.string().nullable(),
});
const categorySchema = z.object({ status: z.int(), archived_at: z.date().nullable() });
const countSchema = z.object({ n: z.int() });

/** The members a create or an edit writes; a member left out is not written. */
export interface ProductWrite {
  readonly category_id?: string;
  readonly name_mm?: string;
  readonly name_en?: string | null;
  readonly sku?: string | null;
  readonly is_sellable?: boolean;
  readonly sell_price_amount?: bigint | null;
  readonly default_low_stock_threshold?: number | null;
  readonly status?: number;
}

export interface ProductListFilter {
  /** `status` of the request (default `[1]`). */
  readonly statuses: readonly number[];
  /** Archived rows are added when they match `statuses`. */
  readonly includeArchived: boolean;
  readonly q?: string;
  readonly categoryId?: string;
  readonly sellable?: boolean;
  readonly sort: ProductSort;
  /** The id of the last row of the previous page (the keys are read from that row). */
  readonly after?: string;
  /** Rows wanted: the page size + 1, to know whether another page follows. */
  readonly take: number;
}

@Injectable()
export class ProductsRepository {
  /**
   * P6.PRD.01 in the order of design D5, one page: `category` = the category's `sort_order`, `name_mm`
   * (collation `my-x-icu`), `id` · `name` = `name_mm`, `id` · `-updated_at` = newest first, `id`. The page
   * after `filter.after` starts after that row's keys, read in the same statement (keyset — API-DATA-05).
   */
  async list(db: Db, companyId: string, filter: ProductListFilter): Promise<ProductRow[]> {
    const after = filter.after === undefined ? Prisma.empty : this.after(companyId, filter);
    const rows = await db.$queryRaw<unknown[]>`
      SELECT ${COLUMNS} FROM ${FROM}
      WHERE ${this.where(companyId, filter)} ${after}
      ORDER BY ${this.order(filter.sort)}
      LIMIT ${filter.take}`;
    return rows.map((row) => rowSchema.parse(row));
  }

  /** The `total` of a list: the rows of the filter, ignoring the cursor and the page size. */
  async count(db: Db, companyId: string, filter: ProductListFilter): Promise<number> {
    const rows = await db.$queryRaw<unknown[]>`
      SELECT count(*)::int AS n FROM ${FROM} WHERE ${this.where(companyId, filter)}`;
    return countSchema.parse(rows[0]).n;
  }

  /** The company's product with its category's names; null when there is none (archived rows too). */
  async find(db: Db, companyId: string, id: string): Promise<ProductRow | null> {
    const rows = await db.$queryRaw<unknown[]>`
      SELECT ${COLUMNS} FROM ${FROM}
      WHERE p.id = ${id}::uuid AND p.company_id = ${companyId}::uuid`;
    return rows.length === 0 ? null : rowSchema.parse(rows[0]);
  }

  /** The company's product locked FOR UPDATE until commit (design D4); null when there is none. */
  async lockById(tx: Tx, companyId: string, id: string): Promise<ProductRow | null> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT ${COLUMNS} FROM ${FROM}
      WHERE p.id = ${id}::uuid AND p.company_id = ${companyId}::uuid FOR UPDATE OF p`;
    return rows.length === 0 ? null : rowSchema.parse(rows[0]);
  }

  /**
   * The company's product locked FOR SHARE until commit (add-product-lines design D4 — a price or status
   * write takes it FOR UPDATE, so a sale line reads the price it will snapshot); null when there is none.
   */
  async lockShared(tx: Tx, companyId: string, id: string): Promise<ProductRow | null> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT ${COLUMNS} FROM ${FROM}
      WHERE p.id = ${id}::uuid AND p.company_id = ${companyId}::uuid FOR SHARE OF p`;
    return rows.length === 0 ? null : rowSchema.parse(rows[0]);
  }

  /**
   * The company's category locked FOR SHARE (design D4 — so it cannot be archived or switched off while a
   * product is written into it); null when the id is no category of the company.
   */
  async shareCategory(
    tx: Tx,
    companyId: string,
    categoryId: string,
  ): Promise<{ readonly status: number; readonly archived_at: Date | null } | null> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT status, archived_at FROM product_categories
      WHERE id = ${categoryId}::uuid AND company_id = ${companyId}::uuid FOR SHARE`;
    return rows.length === 0 ? null : categorySchema.parse(rows[0]);
  }

  /** A non-archived product of the company with this Myanmar name, other than `exceptId`. */
  async nameTaken(tx: Tx, companyId: string, nameMm: string, exceptId?: string): Promise<boolean> {
    const found = await tx.products.findFirst({
      where: {
        company_id: companyId,
        name_mm: nameMm,
        archived_at: null,
        ...(exceptId === undefined ? {} : { id: { not: exceptId } }),
      },
      select: { id: true },
    });
    return found !== null;
  }

  /** A non-archived product of the company with exactly this SKU, other than `exceptId`. */
  async skuTaken(tx: Tx, companyId: string, sku: string, exceptId?: string): Promise<boolean> {
    const found = await tx.products.findFirst({
      where: {
        company_id: companyId,
        sku,
        archived_at: null,
        ...(exceptId === undefined ? {} : { id: { not: exceptId } }),
      },
      select: { id: true },
    });
    return found !== null;
  }

  /** A new ACTIVE product; a taken name or SKU violates `products_name_active` / `products_sku_active`. */
  async insert(
    tx: Tx,
    row: Required<Omit<ProductWrite, 'status'>> & {
      readonly id: string;
      readonly company_id: string;
      readonly at: Date;
    },
  ): Promise<void> {
    const { at, ...members } = row;
    await tx.products.create({
      data: { ...members, status: ProductStatus.ACTIVE, created_at: at, updated_at: at },
    });
  }

  /** Writes exactly the given members and `updated_at`. */
  async updateMembers(tx: Tx, id: string, members: ProductWrite, at: Date): Promise<void> {
    await tx.products.update({ where: { id }, data: { ...members, updated_at: at } });
  }

  /** P6.PRD.06 sets `archived_at`; P6.PRD.07 clears it — nothing is deleted (D-DAT-05). */
  async setArchivedAt(tx: Tx, id: string, archivedAt: Date | null, at: Date): Promise<void> {
    await tx.products.update({
      where: { id },
      data: { archived_at: archivedAt, updated_at: at },
    });
  }

  /** The filters of P6.PRD.01 (design D5): own status, archive, category, sold / shop use, search text. */
  private where(companyId: string, filter: ProductListFilter): Prisma.Sql {
    const conditions = [
      Prisma.sql`p.company_id = ${companyId}::uuid`,
      Prisma.sql`p.status = ANY(${[...filter.statuses]}::smallint[])`,
      Prisma.sql`(${filter.includeArchived}::boolean OR p.archived_at IS NULL)`,
    ];
    if (filter.categoryId !== undefined) {
      conditions.push(Prisma.sql`p.category_id = ${filter.categoryId}::uuid`);
    }
    if (filter.sellable !== undefined) {
      conditions.push(Prisma.sql`p.is_sellable = ${filter.sellable}::boolean`);
    }
    const text = filter.q?.trim() ?? '';
    if (text !== '') {
      // `%` and `_` of the text are data, not pattern syntax (CG-SEC-01).
      const pattern = `%${likeText(text)}%`;
      conditions.push(
        Prisma.sql`(p.name_mm ILIKE ${pattern} OR p.name_en ILIKE ${pattern} OR p.sku ILIKE ${pattern})`,
      );
    }
    return Prisma.join(conditions, ' AND ');
  }

  private order(sort: ProductSort): Prisma.Sql {
    switch (sort) {
      case 'name':
        return Prisma.sql`p.name_mm COLLATE "my-x-icu", p.id`;
      case '-updated_at':
        return Prisma.sql`p.updated_at DESC, p.id`;
      case 'category':
        return Prisma.sql`c.sort_order, p.name_mm COLLATE "my-x-icu", p.id`;
    }
  }

  /**
   * The rows after the cursor row, in the sort's order. The anchor row's keys come from the same statement,
   * so `updated_at` keeps its microseconds (a JS Date would cut them and repeat or skip rows).
   */
  private after(companyId: string, filter: ProductListFilter): Prisma.Sql {
    const anchor = (comparison: Prisma.Sql) => Prisma.sql`AND EXISTS (
      SELECT 1 FROM products a JOIN product_categories ac ON ac.id = a.category_id
      WHERE a.id = ${filter.after}::uuid AND a.company_id = ${companyId}::uuid AND ${comparison})`;
    switch (filter.sort) {
      case 'name':
        return anchor(Prisma.sql`(p.name_mm COLLATE "my-x-icu", p.id) > (a.name_mm, a.id)`);
      case '-updated_at':
        return anchor(
          Prisma.sql`(p.updated_at < a.updated_at OR (p.updated_at = a.updated_at AND p.id > a.id))`,
        );
      case 'category':
        return anchor(
          Prisma.sql`(c.sort_order, p.name_mm COLLATE "my-x-icu", p.id) > (ac.sort_order, a.name_mm, a.id)`,
        );
    }
  }
}
