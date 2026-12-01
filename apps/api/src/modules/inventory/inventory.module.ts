import { Module, type OnModuleInit } from '@nestjs/common';
import { ErrorCode } from '@point/shared';

import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { PeopleModule } from '../people/index.js';
import { CodeTables, PlatformModule, SettingRefs } from '../platform/index.js';
import { SalesStockRegistry } from './ports/sales-stock-port.js';
import { AdjustmentReasons } from './reasons/adjustment-reasons.js';
import { StockAdjustmentReasonSeed } from './reasons/stock-adjustment-reason-seed.js';
import { StockAdjustmentReasonsRepository } from './repositories/stock-adjustment-reasons.repository.js';

// Bounded context `inventory` (ADR-001 · docs/engineering/module-map.md): API Part 6 — the product
// catalogue (categories, products, suppliers, adjustment reasons), stock levels and movements,
// purchases, transfers and counts. add-product-catalogue creates the module (design D1) and adds the
// catalogue's controllers and services group by group; add-stock-levels-usage adds the port
// `SalesStockPort` (its design D1 — part A1), then `StockLedger` and the stock routes (part A2); the
// other stock parts come with #57 – #60.
// add-product-lines adds the base-seed write-off reason (design D3) and the check that the setting
// `stock.refund_damaged_reason_id` points only at an ACTIVE reason (design D10).
@Module({
  imports: [PlatformModule, PeopleModule],
  providers: [
    SalesStockRegistry,
    StockAdjustmentReasonsRepository,
    StockAdjustmentReasonSeed,
    AdjustmentReasons,
  ],
  exports: [SalesStockRegistry, AdjustmentReasons],
})
export class InventoryModule implements OnModuleInit {
  constructor(
    private readonly codeTables: CodeTables,
    private readonly runner: TransactionRunner,
    private readonly reasonSeed: StockAdjustmentReasonSeed,
    private readonly settingRefs: SettingRefs,
    private readonly reasons: AdjustmentReasons,
  ) {}

  onModuleInit(): void {
    // After the payment methods (30), before the notification types (40) — design D3.
    this.codeTables.contribute('stock adjustment reasons', 35, () =>
      this.runner.run((tx) => this.reasonSeed.ensure(tx)),
    );
    // The write-off setting names an ACTIVE reason of the company; `platform` never imports this module.
    this.settingRefs.register(
      'stock_adjustment_reasons',
      (tx, id) => this.reasons.lockActiveShared(tx, id),
      ErrorCode.REASON_INACTIVE,
    );
  }
}
