import { Module, type OnModuleInit } from '@nestjs/common';

import { TargetResolvers } from '../../common/access/resolvers.js';
import { PeopleModule } from '../people/index.js';
import { PlatformModule } from '../platform/index.js';
import { SchedulingModule } from '../scheduling/index.js';
import { SalesStockRegistry } from './ports/sales-stock-port.js';
import { StockLedgerRepository } from './repositories/stock-ledger.repository.js';
import { StockMovementsRepository } from './repositories/stock-movements.repository.js';
import { StockReadsRepository } from './repositories/stock-reads.repository.js';
import { Adjustments } from './stock/adjustments.js';
import { LowStock } from './stock/low-stock.js';
import { ProductPickerController } from './stock/product-picker.controller.js';
import { ProductPicker } from './stock/product-picker.js';
import { StockAccess } from './stock/stock-access.js';
import { StockAdjustmentsController } from './stock/stock-adjustments.controller.js';
import { StockLedger } from './stock/stock-ledger.js';
import { StockLevelsController } from './stock/stock-levels.controller.js';
import { StockLevels } from './stock/stock-levels.js';
import { StockMovementsController } from './stock/stock-movements.controller.js';
import { StockMovements } from './stock/stock-movements.js';
import { StockViews } from './stock/stock-views.js';
import { MyStockUsagesController, StockUsagesController } from './stock/stock-usages.controller.js';
import { UsageBranch } from './stock/usage-branch.js';
import { Usages } from './stock/usages.js';

// Bounded context `inventory` (ADR-001 · docs/engineering/module-map.md): API Part 6 — the product
// catalogue (categories, products, suppliers, adjustment reasons), stock levels and movements,
// purchases, transfers and counts. add-product-catalogue creates the module (design D1) and adds the
// catalogue's controllers and services group by group; add-stock-levels-usage adds `StockLedger`, the
// stock routes and the port `SalesStockPort` (its design D1); the other stock parts come with #57 – #60.
// `ProductPickerController` stays first in `controllers`: `GET /v1/products/picker` must be registered
// before any `GET /v1/products/:id`.
@Module({
  imports: [PlatformModule, PeopleModule, SchedulingModule],
  controllers: [
    ProductPickerController,
    StockLevelsController,
    StockMovementsController,
    StockUsagesController,
    MyStockUsagesController,
    StockAdjustmentsController,
  ],
  providers: [
    SalesStockRegistry,
    StockLedgerRepository,
    StockMovementsRepository,
    StockReadsRepository,
    LowStock,
    StockLedger,
    StockLevels,
    StockMovements,
    StockViews,
    UsageBranch,
    Usages,
    Adjustments,
    ProductPicker,
    StockAccess,
  ],
  exports: [SalesStockRegistry, StockLedger, LowStock, StockMovements],
})
export class InventoryModule implements OnModuleInit {
  constructor(
    private readonly access: StockAccess,
    private readonly targets: TargetResolvers,
  ) {}

  onModuleInit(): void {
    this.access.register(this.targets);
  }
}
