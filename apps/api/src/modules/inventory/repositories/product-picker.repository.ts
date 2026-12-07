import { Injectable } from '@nestjs/common';
import {
  MovementType,
  type PickerPurpose,
  ProductCategoryStatus,
  ProductStatus,
} from '@point/shared';
import { z } from 'zod';

import { likeText } from '../../../common/database/like-text.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';

// P6.PRD.02 (add-stock-levels-usage design D8): the picker's rows in one statement — the products of the
// purpose's set with their quantity at the branch, the caller's most recent usage products and the order.

/** What a read needs of a database handle: the caller's transaction or the read client. */
type Db = Pick<Tx, '$queryRaw'>;

/** The caller's most recent USAGE_OUT products at the branch that come first on the usage list (D8). */
const RECENT_USAGE_PRODUCTS = 5;

export interface PickerFilter {
  readonly branchId: string;
  readonly purpose: PickerPurpose;
  readonly userId: string;
  readonly q?: string;
  readonly categoryId?: string;
  readonly limit: number;
}

export interface PickerRow {
  readonly id: string;
  readonly category_id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly sku: string | null;
  readonly is_sellable: boolean;
  readonly sell_price_amount: bigint | null;
  readonly status: number;
  readonly quantity_on_hand: number;
  readonly effective_threshold: number | null;
  readonly recent: boolean;
}

const rowSchema = z.object({
  id: z.uuid(),
  category_id: z.uuid(),
  name_mm: z.string(),
  name_en: z.string().nullable(),
  sku: z.string().nullable(),
  is_sellable: z.boolean(),
  sell_price_amount: z.bigint().nullable(),
  status: z.int(),
  quantity_on_hand: z.int(),
  effective_threshold: z.int().nullable(),
  recent: z.boolean(),
});

@Injectable()
export class ProductPickerRepository {
  async list(db: Db, filter: PickerFilter): Promise<PickerRow[]> {
    const usage = filter.purpose === 'usage';
    const text = filter.q?.trim() ?? '';
    const pattern = `%${likeText(text)}%`;
    const recent = usage
      ? Prisma.sql`LEFT JOIN (
          SELECT product_id, row_number() OVER (ORDER BY max(occurred_at) DESC, max(id::text) DESC) AS rank
          FROM stock_movements
          WHERE recorded_by_user_id = ${filter.userId}::uuid AND branch_id = ${filter.branchId}::uuid
            AND movement_type = ${MovementType.USAGE_OUT}
          GROUP BY product_id ORDER BY max(occurred_at) DESC, max(id::text) DESC
          LIMIT ${RECENT_USAGE_PRODUCTS}) r ON r.product_id = p.id`
      : Prisma.empty;
    const rows = await db.$queryRaw<unknown[]>`
      SELECT p.id, p.category_id, p.name_mm, p.name_en, p.sku, p.is_sellable, p.sell_price_amount, p.status,
        coalesce(l.quantity_on_hand, 0)::int AS quantity_on_hand,
        coalesce(l.low_stock_threshold, p.default_low_stock_threshold) AS effective_threshold,
        ${usage ? Prisma.sql`(r.rank IS NOT NULL)` : Prisma.sql`FALSE`} AS recent
      FROM products p
      JOIN product_categories c ON c.id = p.category_id
      LEFT JOIN branch_stock_levels l ON l.product_id = p.id AND l.branch_id = ${filter.branchId}::uuid
      ${recent}
      WHERE p.archived_at IS NULL AND c.archived_at IS NULL AND c.status = ${ProductCategoryStatus.ACTIVE}
        AND ${this.purposeSet(filter.purpose)}
        ${filter.categoryId === undefined ? Prisma.empty : Prisma.sql`AND p.category_id = ${filter.categoryId}::uuid`}
        ${text === '' ? Prisma.empty : Prisma.sql`AND (p.name_mm ILIKE ${pattern} OR p.name_en ILIKE ${pattern} OR p.sku ILIKE ${pattern})`}
      ORDER BY (${text}::text <> '' AND lower(p.sku) = lower(${text}::text)) DESC NULLS LAST,
        ${usage ? Prisma.sql`r.rank NULLS LAST, p.is_sellable,` : Prisma.empty}
        c.sort_order, p.name_mm COLLATE "my-x-icu", p.id
      LIMIT ${filter.limit}`;
    return rows.map((row) => rowSchema.parse(row));
  }

  /** The set each purpose draws from (D8): `sale` sold products, `usage` / `purchase` active ones, the rest also stock held. */
  private purposeSet(purpose: PickerPurpose): Prisma.Sql {
    const active = Prisma.sql`p.status = ${ProductStatus.ACTIVE}`;
    switch (purpose) {
      case 'sale':
        return Prisma.sql`${active} AND p.is_sellable`;
      case 'usage':
      case 'purchase':
        return active;
      case 'transfer':
      case 'adjust':
      case 'count':
        return Prisma.sql`(${active} OR coalesce(l.quantity_on_hand, 0) <> 0)`;
    }
  }
}
