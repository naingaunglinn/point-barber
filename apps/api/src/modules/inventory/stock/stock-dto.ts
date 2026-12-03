import {
  type MovementReference,
  type MovementType,
  type StockLevel,
  type StockMovement,
  type WarningDto,
  StockState,
  businessDateOf,
  toMmtIsoMillis,
} from '@point/shared';

import type {
  LevelReadRow,
  MovementRow,
  ProductRow,
  ReasonRow,
} from '../repositories/stock-reads.repository.js';
import { effectiveThreshold, stockState } from './stock-state.js';

// The wire shapes of the stock endpoints (add-stock-levels-usage design D7 · OpenAPI Part 6 `StockLevel` /
// `StockMovement` / `MovementResult`): pure mappers from the rows the reads give. Instants go out in
// Myanmar time to the millisecond (API-DATA-03), so a client can echo `updated_at` as `expected_updated_at`.

export function toProductRef(product: ProductRow): StockLevel['product'] {
  return {
    id: product.id,
    name_mm: product.name_mm,
    name_en: product.name_en,
    sku: product.sku,
    is_sellable: product.is_sellable,
    category_id: product.category_id,
  };
}

/** A branch's row of a product; a branch with no row answers 0 and `updated_at` null (SL3 ★). */
export function toStockLevel(input: {
  readonly branch_id: string;
  readonly product: ProductRow;
  readonly level: LevelReadRow | null;
  readonly incoming_quantity: number;
}): StockLevel {
  const { product, level } = input;
  const quantity = level?.quantity_on_hand ?? 0;
  const own = level?.low_stock_threshold ?? null;
  const threshold = effectiveThreshold(own, product.default_low_stock_threshold);
  return {
    branch_id: input.branch_id,
    product: toProductRef(product),
    quantity_on_hand: quantity,
    low_stock_threshold: own,
    effective_threshold: threshold,
    state: stockState(quantity, threshold),
    incoming_quantity: input.incoming_quantity,
    low_stock_notified_at:
      level === null || level.low_stock_notified_at === null
        ? null
        : toMmtIsoMillis(level.low_stock_notified_at),
    updated_at: level === null ? null : toMmtIsoMillis(level.updated_at),
  };
}

/** A stored movement; a usage or an adjustment carries no reference (the default). */
export function toStockMovement(input: {
  readonly movement: MovementRow;
  readonly product: ProductRow;
  readonly reason: ReasonRow | null;
  readonly balance_after: number;
  readonly recorded_by: string;
  readonly reference?: MovementReference | null;
}): StockMovement {
  const { movement, reason } = input;
  return {
    id: movement.id,
    branch_id: movement.branch_id,
    product: toProductRef(input.product),
    movement_type: movement.movement_type as MovementType,
    quantity_delta: movement.quantity_delta,
    balance_after: input.balance_after,
    reference: input.reference ?? null,
    adjustment_reason:
      reason === null ? null : { id: reason.id, name_mm: reason.name_mm, name_en: reason.name_en },
    note: movement.note,
    occurred_at: toMmtIsoMillis(movement.occurred_at),
    business_date: businessDateOf(movement.business_date),
    recorded_by: { user_id: movement.recorded_by_user_id, display_name: input.recorded_by },
    created_at: toMmtIsoMillis(movement.created_at),
  };
}

/** P6-RULE-03: one warning per touched row, its state — `negative_stock`, or `low_stock` at or below the threshold. */
export function warningsOf(level: StockLevel): WarningDto[] {
  if (level.state === StockState.NEGATIVE) {
    return [
      {
        code: 'negative_stock',
        params: {
          branch_id: level.branch_id,
          product_id: level.product.id,
          quantity_on_hand: level.quantity_on_hand,
        },
      },
    ];
  }
  if (level.state === StockState.LOW) {
    return [
      {
        code: 'low_stock',
        params: {
          branch_id: level.branch_id,
          product_id: level.product.id,
          quantity_on_hand: level.quantity_on_hand,
          threshold: level.effective_threshold,
        },
      },
    ];
  }
  return [];
}
