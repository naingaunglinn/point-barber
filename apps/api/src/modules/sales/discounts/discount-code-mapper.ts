import {
  type AvailableCode,
  type DiscountCode,
  DiscountCodeStatus,
  DiscountScope,
  DiscountType,
  moneyToWire,
  toMmtIso,
  toMmtIsoMillis,
} from '@point/shared';

import type { DiscountCodeRow } from '../repositories/discount-codes.repository.js';

// The one mapper of the OpenAPI `DiscountCode` and `AvailableCode` (CG-API-04 · API-DATA-03 · design D6 /
// D8). Every member is named, so a new column never leaks (`company_id` stays out).

const typeOf = (row: DiscountCodeRow) =>
  row.discount_type === DiscountType.PERCENT ? DiscountType.PERCENT : DiscountType.AMOUNT;
const amountOf = (row: DiscountCodeRow) =>
  row.discount_amount === null ? null : moneyToWire(row.discount_amount);

export function toDiscountCode(
  row: DiscountCodeRow,
  extra: { used: number; branchIds: readonly string[]; createdBy: string },
): DiscountCode {
  return {
    id: row.id,
    code: row.code,
    name_mm: row.name_mm,
    name_en: row.name_en,
    discount_type: typeOf(row),
    discount_percent: row.discount_percent,
    discount_amount: amountOf(row),
    is_public: row.is_public,
    once_per_customer: row.once_per_customer,
    max_uses: row.max_uses,
    used_count: extra.used,
    scope_type:
      row.scope_type === DiscountScope.ALL_BRANCHES
        ? DiscountScope.ALL_BRANCHES
        : DiscountScope.BRANCHES,
    branch_ids: [...extra.branchIds],
    valid_from: row.valid_from,
    valid_to: row.valid_to,
    status:
      row.status === DiscountCodeStatus.ACTIVE
        ? DiscountCodeStatus.ACTIVE
        : DiscountCodeStatus.INACTIVE,
    archived_at: row.archived_at === null ? null : toMmtIso(row.archived_at),
    created_by: { user_id: row.created_by_user_id, display_name: extra.createdBy },
    created_at: toMmtIso(row.created_at),
    // With its milliseconds: the value a client echoes as expected_updated_at (design D8).
    updated_at: toMmtIsoMillis(row.updated_at),
  };
}

export function toAvailableCode(row: DiscountCodeRow): AvailableCode {
  return {
    id: row.id,
    code: row.code,
    name_mm: row.name_mm,
    name_en: row.name_en,
    discount_type: typeOf(row),
    discount_percent: row.discount_percent,
    discount_amount: amountOf(row),
    once_per_customer: row.once_per_customer,
    valid_to: row.valid_to,
  };
}

/** The members an audit row stores (plain JSON: money as a number, `branch_ids` sorted). */
export function auditMembers(
  row: DiscountCodeRow,
  branchIds: readonly string[],
): Record<string, unknown> {
  return {
    code: row.code,
    name_mm: row.name_mm,
    name_en: row.name_en,
    discount_type: row.discount_type,
    discount_percent: row.discount_percent,
    discount_amount: amountOf(row),
    is_public: row.is_public,
    once_per_customer: row.once_per_customer,
    max_uses: row.max_uses,
    scope_type: row.scope_type,
    branch_ids: [...branchIds].sort(),
    valid_from: row.valid_from,
    valid_to: row.valid_to,
    status: row.status,
  };
}
