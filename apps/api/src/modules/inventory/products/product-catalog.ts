import { Injectable } from '@nestjs/common';
import { ProductStatus } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { CurrentCompany } from '../../people/index.js';
import { ProductsRepository } from '../repositories/products.repository.js';

/** What a read needs of a database handle: the caller's transaction or the read client. */
type Db = Parameters<ProductsRepository['find']>[0];

// `ProductCatalog.find` — the public read of a product for the stock changes that name one (add-product-catalogue
// design D1 · "Shared pieces"): #56 – #60 and #57 read it through `inventory/index.ts`, never the table.
// `ProductCatalog.lockShared` — what a sale line needs of a product (add-product-lines design D1 / D4 / D5):
// the row held FOR SHARE to the end of the caller's transaction, so the price and names it snapshots cannot
// change under it (a price edit takes the row FOR UPDATE — add-product-catalogue design D4).

/** A product as other changes read it; an archived row is returned with its `archived_at`. */
export interface CatalogueProduct {
  readonly id: string;
  readonly category_id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly sku: string | null;
  readonly is_sellable: boolean;
  /** Whole MMK; null on a product with no price. */
  readonly sell_price_amount: bigint | null;
  readonly default_low_stock_threshold: number | null;
  /** 0 INACTIVE · 1 ACTIVE (`ProductStatus`). */
  readonly status: number;
  readonly archived_at: Date | null;
}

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

  /** The company's product with this id; null when it is no product of the company. */
  async find(db: Db, id: string): Promise<CatalogueProduct | null> {
    const row = isUuid(id) ? await this.repository.find(db, await this.company.id(), id) : null;
    return row === null
      ? null
      : {
          id: row.id,
          category_id: row.category_id,
          name_mm: row.name_mm,
          name_en: row.name_en,
          sku: row.sku,
          is_sellable: row.is_sellable,
          sell_price_amount: row.sell_price_amount,
          default_low_stock_threshold: row.default_low_stock_threshold,
          status: row.status,
          archived_at: row.archived_at,
        };
  }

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
