import { Injectable } from '@nestjs/common';
import { StockTransferStatus } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The reads the stock write endpoints answer with (add-stock-levels-usage design D7 · D9 · D10): the product
// and reason rows a write checks and shows, the movement as stored, its balance after, the level row and the
// quantity in transit. Reads only — the writes of `branch_stock_levels` and `stock_movements` are in
// `StockLedgerRepository`.

/** A product as the stock DTOs show it, with the state a write checks. */
export interface ProductRow {
  readonly id: string;
  readonly category_id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly sku: string | null;
  readonly is_sellable: boolean;
  readonly status: number;
  readonly archived_at: Date | null;
  readonly default_low_stock_threshold: number | null;
}

export interface ReasonRow {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly status: number;
}

/** A `stock_movements` row with the reason it names. */
export interface MovementRow {
  readonly id: string;
  readonly client_request_id: string | null;
  readonly branch_id: string;
  readonly product_id: string;
  readonly movement_type: number;
  readonly quantity_delta: number;
  readonly adjustment_reason_id: string | null;
  readonly note: string | null;
  readonly occurred_at: Date;
  readonly business_date: Date;
  readonly recorded_by_user_id: string;
  readonly created_at: Date;
}

export interface LevelReadRow {
  readonly id: string;
  readonly quantity_on_hand: number;
  readonly low_stock_threshold: number | null;
  readonly low_stock_notified_at: Date | null;
  readonly updated_at: Date;
}

const MOVEMENT_SELECT = {
  id: true,
  client_request_id: true,
  branch_id: true,
  product_id: true,
  movement_type: true,
  quantity_delta: true,
  adjustment_reason_id: true,
  note: true,
  occurred_at: true,
  business_date: true,
  recorded_by_user_id: true,
  created_at: true,
} as const;

@Injectable()
export class StockReadsRepository {
  product(db: Tx, id: string): Promise<ProductRow | null> {
    return db.products.findUnique({
      where: { id },
      select: {
        id: true,
        category_id: true,
        name_mm: true,
        name_en: true,
        sku: true,
        is_sellable: true,
        status: true,
        archived_at: true,
        default_low_stock_threshold: true,
      },
    });
  }

  reason(db: Tx, id: string): Promise<ReasonRow | null> {
    return db.stock_adjustment_reasons.findUnique({
      where: { id },
      select: { id: true, name_mm: true, name_en: true, status: true },
    });
  }

  async branchExists(db: Tx, id: string): Promise<boolean> {
    return (await db.branches.findUnique({ where: { id }, select: { id: true } })) !== null;
  }

  movement(db: Tx, id: string): Promise<MovementRow | null> {
    return db.stock_movements.findUnique({ where: { id }, select: MOVEMENT_SELECT });
  }

  /** The movement a client request id was saved as (`stock_movements_client_request_uq`). */
  movementByRequestId(db: Tx, key: string): Promise<MovementRow | null> {
    return db.stock_movements.findUnique({
      where: { client_request_id: key },
      select: MOVEMENT_SELECT,
    });
  }

  /**
   * The running balance after the movement: the sum of the pair's movements up to it in (`occurred_at`, `id`)
   * order, so a backdated movement shifts the balances after it (P6.STK.03). One sum on the index
   * (`branch_id`, `product_id`, `occurred_at`).
   */
  async balanceAfter(db: Tx, movement: MovementRow): Promise<number> {
    const rows = await db.$queryRaw<{ balance: number }[]>`
      SELECT COALESCE(SUM(quantity_delta), 0)::int AS balance
      FROM stock_movements
      WHERE branch_id = ${movement.branch_id}::uuid AND product_id = ${movement.product_id}::uuid
        AND (occurred_at, id) <= (${movement.occurred_at}, ${movement.id}::uuid)`;
    return rows[0]?.balance ?? 0;
  }

  level(db: Tx, branchId: string, productId: string): Promise<LevelReadRow | null> {
    return db.branch_stock_levels.findFirst({
      where: { branch_id: branchId, product_id: productId },
      select: {
        id: true,
        quantity_on_hand: true,
        low_stock_threshold: true,
        low_stock_notified_at: true,
        updated_at: true,
      },
    });
  }

  /** Σ `quantity_sent` of the SENT transfers heading to the branch (P6-RULE-13). */
  async incomingQuantity(db: Tx, branchId: string, productId: string): Promise<number> {
    const rows = await db.$queryRaw<{ incoming: number }[]>`
      SELECT COALESCE(SUM(i.quantity_sent), 0)::int AS incoming
      FROM stock_transfer_items i
      JOIN stock_transfers t ON t.id = i.stock_transfer_id
      WHERE t.to_branch_id = ${branchId}::uuid AND i.product_id = ${productId}::uuid
        AND t.status = ${StockTransferStatus.SENT}`;
    return rows[0]?.incoming ?? 0;
  }
}
