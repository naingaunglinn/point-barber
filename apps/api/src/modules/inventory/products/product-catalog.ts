import { Injectable } from '@nestjs/common';
import { ProductStatus } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { CurrentCompany } from '../../people/index.js';
import { ProductsRepository } from '../repositories/products.repository.js';

// `ProductCatalog.lockShared` — what a sale line needs of a product (add-product-lines design D1 / D4 / D5):
// the row held FOR SHARE to the end of the caller's transaction, so the price and names it snapshots cannot
// change under it (a price edit takes the row FOR UPDATE — add-product-catalogue design D4).

/** A product as a sale line sees it. */
export interface SellableProduct {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  /** Whole MMK; null on a product with no price (never sellable). */
  readonly sell_price_amount: bigint | null;
  /** Sold to customers, ACTIVE, not archived and priced: the one test a PRODUCT line makes. */
  readonly sellable: boolean;
}

@Injectable()
export class ProductCatalog {
  constructor(
    private readonly repository: ProductsRepository,
    private readonly company: CurrentCompany,
  ) {}

  /** The product `FOR SHARE`; null when it is no product of the company. */
  async lockShared(tx: Tx, productId: string): Promise<SellableProduct | null> {
    const row = await this.repository.lockShared(tx, await this.company.id(tx), productId);
    if (row === null) return null;
    return {
      id: row.id,
      name_mm: row.name_mm,
      name_en: row.name_en,
      sell_price_amount: row.sell_price_amount,
      sellable:
        row.is_sellable &&
        row.status === ProductStatus.ACTIVE &&
        row.archived_at === null &&
        row.sell_price_amount !== null,
    };
  }
}
