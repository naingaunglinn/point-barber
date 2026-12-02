import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { LevelRow } from '../stock/level-row.js';

// The comparison of the cached quantities with the ledger (add-stock-levels-usage design D11 · P6-RULE-14):
// the recompute locks the level rows and sums the movements under them; the nightly job compares both in one
// read-only statement. A level row without movements has a ledger sum of 0.

/** What a read needs of a database handle. */
type Db = Pick<Tx, '$queryRaw'>;

/** A differing pair: the cached quantity and the sum of its movements. */
export interface LevelMismatch {
  readonly branch_id: string;
  readonly product_id: string;
  readonly cached_quantity: number;
  readonly ledger_quantity: number;
}

export interface ReconcileResult {
  readonly checked: number;
  readonly mismatches: LevelMismatch[];
}

const lockedSchema = z.object({
  id: z.uuid(),
  branch_id: z.uuid(),
  product_id: z.uuid(),
  quantity_on_hand: z.int(),
  low_stock_threshold: z.int().nullable(),
  low_stock_notified_at: z.date().nullable(),
  updated_at: z.date(),
  product_status: z.int(),
  product_archived_at: z.date().nullable(),
  default_low_stock_threshold: z.int().nullable(),
});
const sumSchema = z.object({ branch_id: z.uuid(), product_id: z.uuid(), ledger: z.int() });
const compareSchema = z.object({
  checked: z.int(),
  branch_id: z.uuid().nullable(),
  product_id: z.uuid().nullable(),
  cached: z.int().nullable(),
  ledger: z.int().nullable(),
});

/** The key of a pair in a map. */
export const pairOf = (row: { branch_id: string; product_id: string }): string =>
  `${row.branch_id}/${row.product_id}`;

@Injectable()
export class LevelReconcileRepository {
  /** The level rows of `branchIds` (null = every branch) `FOR UPDATE` in (`branch_id`, `product_id`) order. */
  async lockLevels(tx: Tx, branchIds: readonly string[] | null): Promise<LevelRow[]> {
    const reach =
      branchIds === null
        ? Prisma.empty
        : Prisma.sql`WHERE l.branch_id = ANY(${[...branchIds]}::uuid[])`;
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT l.id, l.branch_id, l.product_id, l.quantity_on_hand, l.low_stock_threshold,
        l.low_stock_notified_at, l.updated_at, p.status AS product_status,
        p.archived_at AS product_archived_at, p.default_low_stock_threshold
      FROM branch_stock_levels l JOIN products p ON p.id = l.product_id
      ${reach}
      ORDER BY l.branch_id, l.product_id FOR UPDATE OF l`;
    return rows.map((row) => ({ ...lockedSchema.parse(row), created: false }));
  }

  /** Σ `quantity_delta` per pair of `branchIds` (null = every branch), read after the level rows are locked. */
  async ledgerSums(tx: Tx, branchIds: readonly string[] | null): Promise<Map<string, number>> {
    const reach =
      branchIds === null
        ? Prisma.empty
        : Prisma.sql`WHERE branch_id = ANY(${[...branchIds]}::uuid[])`;
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT branch_id, product_id, sum(quantity_delta)::int AS ledger
      FROM stock_movements ${reach} GROUP BY branch_id, product_id`;
    return new Map(rows.map((row) => sumSchema.parse(row)).map((r) => [pairOf(r), r.ledger]));
  }

  /**
   * The nightly check in one read-only statement, so `checked` and the mismatches come from one snapshot: every
   * level row with the sum of its movements; the differing ones are listed.
   */
  async compareAll(db: Db): Promise<ReconcileResult> {
    const rows = await db.$queryRaw<unknown[]>`
      WITH pairs AS (
        SELECT l.branch_id, l.product_id, l.quantity_on_hand AS cached,
          COALESCE(SUM(m.quantity_delta), 0)::int AS ledger
        FROM branch_stock_levels l
        LEFT JOIN stock_movements m ON m.branch_id = l.branch_id AND m.product_id = l.product_id
        GROUP BY l.branch_id, l.product_id, l.quantity_on_hand)
      SELECT t.checked, d.branch_id, d.product_id, d.cached, d.ledger
      FROM (SELECT count(*)::int AS checked FROM pairs) t
      LEFT JOIN (SELECT * FROM pairs WHERE cached <> ledger) d ON TRUE
      ORDER BY d.branch_id, d.product_id`;
    const parsed = rows.map((row) => compareSchema.parse(row));
    return {
      checked: parsed[0]?.checked ?? 0,
      mismatches: parsed.flatMap((row) =>
        row.branch_id === null ||
        row.product_id === null ||
        row.cached === null ||
        row.ledger === null
          ? []
          : [
              {
                branch_id: row.branch_id,
                product_id: row.product_id,
                cached_quantity: row.cached,
                ledger_quantity: row.ledger,
              },
            ],
      ),
    };
  }
}
