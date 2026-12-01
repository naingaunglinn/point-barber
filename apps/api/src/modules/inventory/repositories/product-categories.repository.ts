import { Injectable } from '@nestjs/common';
import { ProductCategoryStatus } from '@point/shared';
import { z } from 'zod';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';
import { Prisma } from '../../../generated/prisma/client.js';

// The only writer of `product_categories` (ADR-001 rule 1 · module map · add-product-catalogue design D1 /
// D4 / D5 / D7). The list reads with the read client; locks and writes take the caller's transaction.

/** A stored category with its `product_count`: the non-archived products, INACTIVE ones included. */
export interface ProductCategoryRow {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly sort_order: number;
  /** `product_categories_status_chk`: 0 INACTIVE · 1 ACTIVE. */
  readonly status: number;
  readonly archived_at: Date | null;
  readonly updated_at: Date;
  readonly product_count: number;
}

/** A category row before its count is known (the lock reads only the row). */
type Stored = Omit<ProductCategoryRow, 'product_count'>;

/** What a read needs of a database handle: the caller's transaction or the read client. */
type Db = Pick<Tx, '$queryRaw'>;

const COUNT = Prisma.sql`(SELECT count(*) FROM products p
  WHERE p.category_id = c.id AND p.archived_at IS NULL)::int AS product_count`;
const COLUMNS = Prisma.sql`c.id, c.name_mm, c.name_en, c.sort_order, c.status, c.archived_at, c.updated_at`;

const rowSchema = z.object({
  id: z.uuid(),
  name_mm: z.string(),
  name_en: z.string().nullable(),
  sort_order: z.int(),
  status: z.int(),
  archived_at: z.date().nullable(),
  updated_at: z.date(),
  product_count: z.int(),
});
const storedSchema = rowSchema.omit({ product_count: true });
const nextSchema = z.object({ next: z.int() });
const countSchema = z.object({ n: z.int() });

/** The members a create or an edit writes; a member left out is not written. */
export interface ProductCategoryWrite {
  readonly name_mm?: string;
  readonly name_en?: string | null;
  readonly sort_order?: number;
  readonly status?: number;
}

@Injectable()
export class ProductCategoriesRepository {
  /**
   * P6.CAT.01 in the one order of design D5: `sort_order`, `name_mm` (Myanmar collation, AD-L10N-08), `id`;
   * archived rows only when asked. A short master list: no paging, a ceiling read (CG-PERF-02).
   */
  async list(
    db: Db,
    companyId: string,
    filter: { readonly statuses: readonly number[]; readonly includeArchived: boolean },
  ): Promise<ProductCategoryRow[]> {
    const rows = await db.$queryRaw<unknown[]>`
      SELECT ${COLUMNS}, ${COUNT} FROM product_categories c
      WHERE c.company_id = ${companyId}::uuid AND c.status = ANY(${[...filter.statuses]}::smallint[])
        AND (${filter.includeArchived}::boolean OR c.archived_at IS NULL)
      ORDER BY c.sort_order, c.name_mm COLLATE "my-x-icu", c.id
      LIMIT ${READ_ROW_CEILING + 1}`;
    return assertWithinCeiling(rows, 'ProductCategoriesRepository.list').map((row) =>
      rowSchema.parse(row),
    );
  }

  /** The company's category with its count, read inside the caller's transaction; null when none. */
  async find(db: Db, companyId: string, id: string): Promise<ProductCategoryRow | null> {
    const rows = await db.$queryRaw<unknown[]>`
      SELECT ${COLUMNS}, ${COUNT} FROM product_categories c
      WHERE c.id = ${id}::uuid AND c.company_id = ${companyId}::uuid`;
    return rows.length === 0 ? null : rowSchema.parse(rows[0]);
  }

  /** The company's category locked FOR UPDATE until commit (design D4); null when there is none. */
  async lockById(tx: Tx, companyId: string, id: string): Promise<Stored | null> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT ${COLUMNS} FROM product_categories c
      WHERE c.id = ${id}::uuid AND c.company_id = ${companyId}::uuid FOR UPDATE`;
    return rows.length === 0 ? null : storedSchema.parse(rows[0]);
  }

  /**
   * Every non-archived category of the company locked FOR UPDATE in `id` order (design D4 — reorder), in
   * list order; ceiling read.
   */
  async lockActive(tx: Tx, companyId: string): Promise<Stored[]> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT ${COLUMNS} FROM product_categories c
      WHERE c.company_id = ${companyId}::uuid AND c.archived_at IS NULL
      ORDER BY c.id LIMIT ${READ_ROW_CEILING + 1} FOR UPDATE`;
    return assertWithinCeiling(rows, 'ProductCategoriesRepository.lockActive')
      .map((row) => storedSchema.parse(row))
      .sort((a, b) => a.sort_order - b.sort_order || (a.name_mm < b.name_mm ? -1 : 1));
  }

  /** PC1 · D7: the highest `sort_order` of the non-archived categories + 1, or 1 when there is none. */
  async nextSortOrder(tx: Tx, companyId: string): Promise<number> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT (coalesce(max(sort_order), 0) + 1)::int AS next FROM product_categories
      WHERE company_id = ${companyId}::uuid AND archived_at IS NULL`;
    return nextSchema.parse(rows[0]).next;
  }

  /** The non-archived products of a category, INACTIVE ones included (P6.CAT.04), read after the lock. */
  async liveProductCount(tx: Tx, id: string): Promise<number> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT count(*)::int AS n FROM products WHERE category_id = ${id}::uuid AND archived_at IS NULL`;
    return countSchema.parse(rows[0]).n;
  }

  /** A non-archived category of the company with this Myanmar name, other than `exceptId` (design D4). */
  async nameTaken(tx: Tx, companyId: string, nameMm: string, exceptId?: string): Promise<boolean> {
    const found = await tx.product_categories.findFirst({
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

  /** A new ACTIVE category; a taken Myanmar name violates `product_categories_name_active` (→ 409). */
  async insert(
    tx: Tx,
    row: Required<Omit<ProductCategoryWrite, 'status'>> & {
      readonly id: string;
      readonly company_id: string;
      readonly at: Date;
    },
  ): Promise<void> {
    const { at, ...members } = row;
    await tx.product_categories.create({
      data: { ...members, status: ProductCategoryStatus.ACTIVE, created_at: at, updated_at: at },
    });
  }

  /** Writes exactly the given members and `updated_at`. */
  async updateMembers(tx: Tx, id: string, members: ProductCategoryWrite, at: Date): Promise<void> {
    await tx.product_categories.update({ where: { id }, data: { ...members, updated_at: at } });
  }

  /** P6.CAT.04 sets `archived_at`; P6.CAT.05 clears it — nothing is deleted (D-DAT-05). */
  async setArchivedAt(tx: Tx, id: string, archivedAt: Date | null, at: Date): Promise<void> {
    await tx.product_categories.update({
      where: { id },
      data: { archived_at: archivedAt, updated_at: at },
    });
  }
}
