import { Injectable } from '@nestjs/common';
import { businessDateOf } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { MovementInput, MovementRef, MovementRefColumn } from '../stock/movement-input.js';

// The only code that writes `branch_stock_levels` and `stock_movements` (add-stock-levels-usage design D1 ·
// D4 · D5; module-map "Table ownership"). `StockLedger` calls it in the one lock order of P6-RULE-02 —
// the product rows `FOR SHARE`, then the level rows `FOR UPDATE` — and in no other.

/** A product row as `lockProducts` reads it (under `FOR SHARE`). */
export interface LockedProduct {
  readonly id: string;
  readonly status: number;
  readonly archived_at: Date | null;
  readonly default_low_stock_threshold: number | null;
}

/** A level row as `lockLevel` reads it (under `FOR UPDATE`). */
export interface LockedLevel {
  readonly id: string;
  readonly quantity_on_hand: number;
  readonly low_stock_threshold: number | null;
  readonly low_stock_notified_at: Date | null;
  readonly updated_at: Date;
}

/** The MMT `date` column of an instant (CG-TIME-02). */
const dateColumn = (at: Date): Date => new Date(`${businessDateOf(at)}T00:00:00Z`);

/** The value of one reference column of a movement, null when the movement carries another one. */
function refColumn(ref: MovementRef | undefined, column: MovementRefColumn): string | null {
  if (ref === undefined) return null;
  return (ref as Partial<Record<MovementRefColumn, string>>)[column] ?? null;
}

@Injectable()
export class StockLedgerRepository {
  /** One product row `FOR SHARE`, or null when the product does not exist. */
  async lockProduct(tx: Tx, productId: string): Promise<LockedProduct | null> {
    const rows = await tx.$queryRaw<LockedProduct[]>`
      SELECT id::text AS id, status, archived_at, default_low_stock_threshold
      FROM products WHERE id = ${productId}::uuid FOR SHARE`;
    return rows[0] ?? null;
  }

  /** The level row of the pair at quantity 0 when it has none; true when this call inserted it. */
  async ensureLevel(
    tx: Tx,
    level: { id: string; branch_id: string; product_id: string },
    now: Date,
  ): Promise<boolean> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO branch_stock_levels (id, branch_id, product_id, quantity_on_hand, updated_at)
      VALUES (${level.id}::uuid, ${level.branch_id}::uuid, ${level.product_id}::uuid, 0, ${now})
      ON CONFLICT (branch_id, product_id) DO NOTHING
      RETURNING id::text AS id`;
    return rows.length > 0;
  }

  /** The pair's level row `FOR UPDATE` (it exists — `ensureLevel` ran first). */
  async lockLevel(tx: Tx, branchId: string, productId: string): Promise<LockedLevel> {
    const rows = await tx.$queryRaw<LockedLevel[]>`
      SELECT id::text AS id, quantity_on_hand, low_stock_threshold, low_stock_notified_at, updated_at
      FROM branch_stock_levels
      WHERE branch_id = ${branchId}::uuid AND product_id = ${productId}::uuid
      FOR UPDATE`;
    const row = rows[0];
    if (row === undefined) throw new Error('stock level row missing after ensureLevel');
    return row;
  }

  /** Appends one movement (the ledger is append-only — `stock_movements_no_update`). */
  async insertMovement(
    tx: Tx,
    movement: MovementInput & { readonly id: string; readonly recorded_by_user_id: string },
  ): Promise<void> {
    await tx.stock_movements.create({
      data: {
        id: movement.id,
        client_request_id: movement.client_request_id ?? null,
        branch_id: movement.branch_id,
        product_id: movement.product_id,
        movement_type: movement.movement_type,
        quantity_delta: movement.quantity_delta,
        purchase_item_id: refColumn(movement.ref, 'purchase_item_id'),
        stock_transfer_item_id: refColumn(movement.ref, 'stock_transfer_item_id'),
        sale_item_id: refColumn(movement.ref, 'sale_item_id'),
        refund_item_id: refColumn(movement.ref, 'refund_item_id'),
        stock_count_item_id: refColumn(movement.ref, 'stock_count_item_id'),
        adjustment_reason_id: movement.adjustment_reason_id ?? null,
        note: movement.note ?? null,
        occurred_at: movement.occurred_at,
        business_date: dateColumn(movement.occurred_at),
        recorded_by_user_id: movement.recorded_by_user_id,
      },
    });
  }

  /** Adds `delta` to the cache and stamps `updated_at`; returns the new quantity. */
  async addQuantity(tx: Tx, levelId: string, delta: number, now: Date): Promise<number> {
    const row = await tx.branch_stock_levels.update({
      where: { id: levelId },
      data: { quantity_on_hand: { increment: delta }, updated_at: now },
      select: { quantity_on_hand: true },
    });
    return row.quantity_on_hand;
  }

  /** Sets the cache to the ledger sum (P6.STK.08): no movement is written. */
  async setQuantity(tx: Tx, levelId: string, quantity: number, now: Date): Promise<void> {
    await tx.branch_stock_levels.update({
      where: { id: levelId },
      data: { quantity_on_hand: quantity, updated_at: now },
    });
  }

  /** Sets the branch threshold override (null = the product default) and stamps `updated_at` (P6.STK.02). */
  async setThreshold(tx: Tx, levelId: string, threshold: number | null, now: Date): Promise<void> {
    await tx.branch_stock_levels.update({
      where: { id: levelId },
      data: { low_stock_threshold: threshold, updated_at: now },
    });
  }

  /** Sets or clears the once-per-crossing flag (P6-RULE-04). */
  async setNotifiedAt(tx: Tx, levelId: string, at: Date | null): Promise<void> {
    await tx.branch_stock_levels.update({
      where: { id: levelId },
      data: { low_stock_notified_at: at },
    });
  }
}
