import {
  type ProductCategory,
  ProductCategoryStatus,
  toMmtIso,
  toMmtIsoMillis,
} from '@point/shared';

import type { ProductCategoryRow } from '../repositories/product-categories.repository.js';

// The one mapper of the OpenAPI `ProductCategory` (CG-API-04 · API-DATA-03 · design D5). Every member named,
// so a new column never leaks (`company_id`, `created_at` stay out).
export function toProductCategory(row: ProductCategoryRow): ProductCategory {
  return {
    id: row.id,
    name_mm: row.name_mm,
    name_en: row.name_en,
    sort_order: row.sort_order,
    status:
      row.status === ProductCategoryStatus.ACTIVE
        ? ProductCategoryStatus.ACTIVE
        : ProductCategoryStatus.INACTIVE,
    archived_at: row.archived_at === null ? null : toMmtIso(row.archived_at),
    product_count: row.product_count,
    // With its milliseconds: the value a client echoes as expected_updated_at (design D4).
    updated_at: toMmtIsoMillis(row.updated_at),
  };
}
