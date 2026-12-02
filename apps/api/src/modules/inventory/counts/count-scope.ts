import { Injectable } from '@nestjs/common';
import { ProductStatus } from '@point/shared';
import { z } from 'zod';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';

// The product set of a count (add-stock-counts design D5 · P6-RULE-10 · owner D8 · CN3 ★): the company's
// non-archived products that are ACTIVE (with or without a level row — the first count of a branch is its
// opening balance, P6-RULE-16) plus the INACTIVE ones whose quantity at the branch is not 0, inside the chosen
// categories when there are any. One statement reads every non-archived product with its quantity; the
// filter is `isCounted`, a pure rule.

export interface ScopeLine {
  readonly product_id: string;
  readonly status: number;
  readonly expected_quantity: number;
}

/** P6-RULE-10: an ACTIVE product is counted whatever its quantity; an INACTIVE one only while it holds stock. */
export function isCounted(line: Pick<ScopeLine, 'status' | 'expected_quantity'>): boolean {
  return line.status === ProductStatus.ACTIVE || line.expected_quantity !== 0;
}

const rowSchema = z.object({ product_id: z.uuid(), status: z.int(), expected_quantity: z.int() });

@Injectable()
export class CountScope {
  /**
   * The lines of a count started now: `expected_quantity` = the branch level, 0 without a row, in category
   * `sort_order`, `name_mm` (ICU `my-x-icu`), id order. No lock: the quantity is a snapshot (F-P6-07).
   */
  async linesFor(
    db: Pick<Tx, '$queryRaw'>,
    scope: {
      readonly company_id: string;
      readonly branch_id: string;
      readonly category_ids: readonly string[];
    },
  ): Promise<ScopeLine[]> {
    const categories =
      scope.category_ids.length === 0
        ? Prisma.empty
        : Prisma.sql`AND p.category_id = ANY(${[...scope.category_ids]}::uuid[])`;
    const rows = await db.$queryRaw<unknown[]>`
      SELECT p.id AS product_id, p.status, COALESCE(l.quantity_on_hand, 0)::int AS expected_quantity
      FROM products p
      JOIN product_categories c ON c.id = p.category_id
      LEFT JOIN branch_stock_levels l ON l.product_id = p.id AND l.branch_id = ${scope.branch_id}::uuid
      WHERE p.company_id = ${scope.company_id}::uuid AND p.archived_at IS NULL ${categories}
      ORDER BY c.sort_order, p.name_mm COLLATE "my-x-icu", p.id`;
    return rows.map((row) => rowSchema.parse(row)).filter(isCounted);
  }
}
