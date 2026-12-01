import { Module } from '@nestjs/common';

import { PeopleModule } from '../people/index.js';
import { PlatformModule } from '../platform/index.js';
import { ProductCategoriesController } from './categories/product-categories.controller.js';
import { ProductCategoryReads } from './categories/product-category-reads.js';
import { ProductCategoryWrites } from './categories/product-category-writes.js';
import { SalesStockRegistry } from './ports/sales-stock-port.js';
import { ProductCategoriesRepository } from './repositories/product-categories.repository.js';

// Bounded context `inventory` (ADR-001 · docs/engineering/module-map.md): API Part 6 — the product
// catalogue (categories, products, suppliers, adjustment reasons), stock levels and movements,
// purchases, transfers and counts. add-product-catalogue creates the module (design D1) and adds the
// catalogue's controllers and services group by group (the product categories first); add-stock-levels-usage
// adds the port `SalesStockPort` (its design D1 — part A1), then `StockLedger` and the stock routes
// (part A2); the other stock parts come with #57 – #60.
@Module({
  imports: [PlatformModule, PeopleModule],
  controllers: [ProductCategoriesController],
  providers: [
    SalesStockRegistry,
    ProductCategoriesRepository,
    ProductCategoryReads,
    ProductCategoryWrites,
  ],
  exports: [SalesStockRegistry],
})
export class InventoryModule {}
