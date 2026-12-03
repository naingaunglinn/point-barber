import type { MovementRow } from '../repositories/stock-reads.repository.js';

// The audit actions of this change's writes (add-stock-levels-usage design D12 · P6-RULE-15): each
// controller's `@Audited` list and each service's `Audit.emit` name the same constant.
export const STOCK_USAGE = 'stock.usage';
export const STOCK_ADJUST = 'stock.adjust';
export const STOCK_THRESHOLD_UPDATE = 'stock_level.threshold_update';
export const STOCK_LEVELS_RECOMPUTED = 'stock.levels_recomputed';

/** The movement as the audit row records it: ids, amounts and the note (P6-RULE-15). */
export function auditAfter(movement: MovementRow): Record<string, unknown> {
  return {
    id: movement.id,
    branch_id: movement.branch_id,
    product_id: movement.product_id,
    movement_type: movement.movement_type,
    quantity_delta: movement.quantity_delta,
    adjustment_reason_id: movement.adjustment_reason_id,
    note: movement.note,
    occurred_at: movement.occurred_at.toISOString(),
  };
}
