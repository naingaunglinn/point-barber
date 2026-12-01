import { Module, type OnModuleInit } from '@nestjs/common';

import { OrSelfResolvers, TargetResolvers } from '../../common/access/resolvers.js';
import { PeopleModule } from '../people/index.js';
import { PlatformModule } from '../platform/index.js';
import { SalesStockRegistry } from './ports/sales-stock-port.js';
import { StockLedgerRepository } from './repositories/stock-ledger.repository.js';
import { StockMovementsRepository } from './repositories/stock-movements.repository.js';
import { TransfersRepository } from './repositories/transfers.repository.js';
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
import { MyStockUsagesController, StockUsagesController } from './stock/stock-usages.controller.js';
import { Usages } from './stock/usages.js';
import { TransferAccess } from './transfers/transfer-access.js';
import { TransferChecks } from './transfers/transfer-checks.js';
import { TransferDtos } from './transfers/transfer-dtos.js';
import { TransferReads } from './transfers/transfer-reads.js';
import { TransferReceive } from './transfers/transfer-receive.js';
import { TransferSend } from './transfers/transfer-send.js';
import { TransferWrites } from './transfers/transfer-writes.js';
import { MyTransfersController, TransfersController } from './transfers/transfers.controller.js';

// Bounded context `inventory` (ADR-001 · docs/engineering/module-map.md): API Part 6 — the product
// catalogue (categories, products, suppliers, adjustment reasons), stock levels and movements,
// purchases, transfers and counts. add-product-catalogue creates the module (design D1) and adds the
// catalogue's controllers and services group by group; add-stock-levels-usage adds `StockLedger`, the
// stock routes and the port `SalesStockPort` (its design D1); add-stock-transfers adds the transfer routes (P6.TRF.01 – 09, `transfers/`); the other stock parts come with #57 – #60.
// `ProductPickerController` stays first in `controllers`: `GET /v1/products/picker` must be registered
// before any `GET /v1/products/:id`.
@Module({
  imports: [PlatformModule, PeopleModule],
  controllers: [
    ProductPickerController,
    StockLevelsController,
    StockMovementsController,
    StockUsagesController,
    MyStockUsagesController,
    StockAdjustmentsController,
    TransfersController,
    MyTransfersController,
  ],
  providers: [
    SalesStockRegistry,
    StockLedgerRepository,
    StockMovementsRepository,
    LowStock,
    StockLedger,
    StockLevels,
    StockMovements,
    Usages,
    Adjustments,
    ProductPicker,
    StockAccess,
    TransfersRepository,
    TransferDtos,
    TransferChecks,
    TransferWrites,
    TransferSend,
    TransferReceive,
    TransferReads,
    TransferAccess,
  ],
  exports: [SalesStockRegistry, StockLedger, LowStock, StockMovements],
})
export class InventoryModule implements OnModuleInit {
  constructor(
    private readonly access: StockAccess,
    private readonly transfers: TransferAccess,
    private readonly targets: TargetResolvers,
    private readonly orSelf: OrSelfResolvers,
  ) {}

  onModuleInit(): void {
    this.access.register(this.targets);
    this.transfers.register(this.targets, this.orSelf);
  }
}
