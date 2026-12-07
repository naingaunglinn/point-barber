import { type AdjustmentReason, AdjustmentReasonStatus, toMmtIsoMillis } from '@point/shared';

import type { AdjustmentReasonRow } from '../repositories/stock-adjustment-reasons.repository.js';
import { WRITE_OFF_SETTING_KEY } from './write-off-setting.js';

// The one mapper of the OpenAPI `AdjustmentReason` (CG-API-04 · API-DATA-03 · design D5). Every member named,
// so a new column never leaks (`company_id`, `created_at` stay out); `updated_at` with its milliseconds —
// the value a client echoes as `expected_updated_at` (design D4). `used_by_setting` is the setting's key on the
// reason the write-off setting points at now (`inUseId` — add-product-lines design D10 · PC8 ★), else null.
export function toAdjustmentReason(row: AdjustmentReasonRow, inUseId: string): AdjustmentReason {
  return {
    id: row.id,
    name_mm: row.name_mm,
    name_en: row.name_en,
    sort_order: row.sort_order,
    status:
      row.status === AdjustmentReasonStatus.ACTIVE
        ? AdjustmentReasonStatus.ACTIVE
        : AdjustmentReasonStatus.INACTIVE,
    used_by_setting: row.id === inUseId ? WRITE_OFF_SETTING_KEY : null,
    updated_at: toMmtIsoMillis(row.updated_at),
  };
}
