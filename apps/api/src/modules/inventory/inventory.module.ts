import { Module } from '@nestjs/common';

import { PeopleModule } from '../people/index.js';
import { PlatformModule } from '../platform/index.js';
import { ProductCategoriesController } from './categories/product-categories.controller.js';
import { ProductCategoryReads } from './categories/product-category-reads.js';
import { ProductCategoryWrites } from './categories/product-category-writes.js';
import { ProductArchiveGuard } from './products/product-archive-guard.js';
import { ProductReads } from './products/product-reads.js';
import { ProductWrites } from './products/product-writes.js';
import { ProductsController } from './products/products.controller.js';
import { StockSummary } from './products/stock-summary.js';
import { ProductCategoriesRepository } from './repositories/product-categories.repository.js';
import { ProductsRepository } from './repositories/products.repository.js';
import { StockReadsRepository } from './repositories/stock-reads.repository.js';

// Bounded context `inventory` (ADR-001 · docs/engineering/module-map.md): API Part 6 — the product
// catalogue (categories, products, suppliers, adjustment reasons), stock levels and movements,
// purchases, transfers and counts. add-product-catalogue creates the module (design D1) and adds the
// catalogue's controllers and services group by group (the product categories, then the products); the stock parts come with #56 – #60.
@Module({
  imports: [PlatformModule, PeopleModule],
  controllers: [ProductCategoriesController, ProductsController],
  providers: [
    ProductCategoriesRepository,
    ProductCategoryReads,
    ProductCategoryWrites,
    ProductsRepository,
    StockReadsRepository,
    StockSummary,
    ProductArchiveGuard,
    ProductReads,
    ProductWrites,
  ],
})
export class InventoryModule {}
