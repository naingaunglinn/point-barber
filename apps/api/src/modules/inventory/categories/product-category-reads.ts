import { Injectable } from '@nestjs/common';
import type { ProductCategory, ProductCategoryListQuery } from '@point/shared';

import { CurrentCompany } from '../../people/index.js';
import { ProductCategoriesRepository } from '../repositories/product-categories.repository.js';
import { toProductCategory } from './product-category-mapper.js';

/** What a read needs of a database handle: the caller's transaction or the read client. */
type Db = Parameters<ProductCategoriesRepository['list']>[0];

// P6.CAT.01 — the operational list of the pickers and the management list of the Products screen
// (add-product-catalogue design D5). The access check of `status=0` and `include_archived=true` is the
// controller's (design D2); this reads what it is asked.
@Injectable()
export class ProductCategoryReads {
  constructor(
    private readonly repository: ProductCategoriesRepository,
    private readonly company: CurrentCompany,
  ) {}

  /** Categories by `sort_order`, `name_mm`, `id` with `product_count` (non-archived products). */
  async list(db: Db, query: ProductCategoryListQuery): Promise<ProductCategory[]> {
    const rows = await this.repository.list(db, await this.company.id(), {
      statuses: query.status,
      includeArchived: query.include_archived,
    });
    return rows.map(toProductCategory);
  }
}
