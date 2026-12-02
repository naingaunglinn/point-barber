import { type AdjustmentReason, AdjustmentReasonStatus, toMmtIsoMillis } from '@point/shared';

import type { AdjustmentReasonRow } from '../repositories/stock-adjustment-reasons.repository.js';

// The one mapper of the OpenAPI `AdjustmentReason` (CG-API-04 · API-DATA-03 · design D5). Every member named,
// so a new column never leaks (`company_id`, `created_at` stay out); `updated_at` with its milliseconds —
// the value a client echoes as `expected_updated_at` (design D4). `used_by_setting` is null in this change:
// the setting `stock.refund_damaged_reason_id` and its lock arrive with `add-product-lines` (PC8 ★).
export function toAdjustmentReason(row: AdjustmentReasonRow): AdjustmentReason {
  return {
    id: row.id,
    name_mm: row.name_mm,
    name_en: row.name_en,
    sort_order: row.sort_order,
    status:
      row.status === AdjustmentReasonStatus.ACTIVE
        ? AdjustmentReasonStatus.ACTIVE
        : AdjustmentReasonStatus.INACTIVE,
    used_by_setting: null,
    updated_at: toMmtIsoMillis(row.updated_at),
  };
}
