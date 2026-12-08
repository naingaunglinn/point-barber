import { Module, type OnModuleInit } from '@nestjs/common';
import { ErrorCode } from '@point/shared';

import { OrSelfResolvers, TargetResolvers } from '../../common/access/resolvers.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { FinanceModule, PurchaseLabelsRegistry } from '../finance/index.js';
import { PeopleModule } from '../people/index.js';
import {
  CodeTables,
  DashboardRegistry,
  Jobs,
  PlatformModule,
  ReportRegistry,
  SettingRefs,
} from '../platform/index.js';
import { SchedulingModule } from '../scheduling/index.js';
import { InventoryDashboard } from './dashboard/inventory-dashboard.js';
import { ProductCategoriesController } from './categories/product-categories.controller.js';
import { CountAccess } from './counts/count-access.js';
import { CountCancel } from './counts/count-cancel.js';
import { CountEvents } from './counts/count-events.js';
import { CountNotifier } from './counts/count-notifier.js';
import { CountDto } from './counts/count-dto.js';
import { CountEntries } from './counts/count-entries.js';
import { CountPost } from './counts/count-post.js';
import { CountReads } from './counts/count-reads.js';
import { CountReviews } from './counts/count-reviews.js';
import { CountScope } from './counts/count-scope.js';
import { CountStart } from './counts/count-start.js';
import { StockCountsController } from './counts/stock-counts.controller.js';
import { ProductCategoryReads } from './categories/product-category-reads.js';
import { ProductCategoryWrites } from './categories/product-category-writes.js';
import { SalesStockRegistry } from './ports/sales-stock-port.js';
import { ProductArchiveGuard } from './products/product-archive-guard.js';
import { ProductCatalog } from './products/product-catalog.js';
import { ProductReads } from './products/product-reads.js';
import { ProductWrites } from './products/product-writes.js';
import { ProductsController } from './products/products.controller.js';
import { StockSummary } from './products/stock-summary.js';
import { AdjustmentReasonReads } from './reasons/adjustment-reason-reads.js';
import { AdjustmentReasonWrites } from './reasons/adjustment-reason-writes.js';
import { WriteOffSetting } from './reasons/write-off-setting.js';
import { AdjustmentReasons } from './reasons/adjustment-reasons.js';
import { AdjustmentReasonsController } from './reasons/adjustment-reasons.controller.js';
import { StockAdjustmentReasonSeed } from './reasons/stock-adjustment-reason-seed.js';
import { StockReport } from './reports/stock.report.js';
import { StockReportRepository } from './repositories/stock-report.repository.js';
import { ProductCategoriesRepository } from './repositories/product-categories.repository.js';
import { ProductsRepository } from './repositories/products.repository.js';
import { StockAdjustmentReasonsRepository } from './repositories/stock-adjustment-reasons.repository.js';
import { SuppliersRepository } from './repositories/suppliers.repository.js';
import { StockLedgerRepository } from './repositories/stock-ledger.repository.js';
import { StockCountsRepository } from './repositories/stock-counts.repository.js';
import { StockMovementsRepository } from './repositories/stock-movements.repository.js';
import { LevelReconcileRepository } from './repositories/level-reconcile.repository.js';
import { ProductPickerRepository } from './repositories/product-picker.repository.js';
import { StockLevelReadsRepository } from './repositories/stock-level-reads.repository.js';
import { PurchaseAccess } from './purchases/purchase-access.js';
import { PurchaseChecks } from './purchases/purchase-checks.js';
import { PurchaseDtos } from './purchases/purchase-dtos.js';
import { PurchaseCosts } from './purchases/purchase-costs.js';
import { PurchaseLabelsAdapter } from './purchases/purchase-labels-adapter.js';
import { PurchaseNotifier } from './purchases/purchase-notifier.js';
import { PurchasePost } from './purchases/purchase-post.js';
import { PurchaseReads } from './purchases/purchase-reads.js';
import { PurchaseWrites } from './purchases/purchase-writes.js';
import { PurchasesController } from './purchases/purchases.controller.js';
import { SupplierPickerController } from './purchases/supplier-picker.controller.js';
import { SupplierPicker } from './purchases/supplier-picker.js';
import { PurchasesRepository } from './repositories/purchases.repository.js';
import { StockReadsRepository } from './repositories/stock-reads.repository.js';
import { TransfersRepository } from './repositories/transfers.repository.js';
import { Adjustments } from './stock/adjustments.js';
import { LowStock } from './stock/low-stock.js';
import { ProductPickerController } from './stock/product-picker.controller.js';
import { ProductPicker } from './stock/product-picker.js';
import {
  ReconcileLevelsJob,
  STOCK_RECONCILE_LEVELS,
  STOCK_RECONCILE_LEVELS_CRON,
} from './stock/reconcile-levels-job.js';
import { StockAccess } from './stock/stock-access.js';
import { StockAdjustmentsController } from './stock/stock-adjustments.controller.js';
import { StockLedger } from './stock/stock-ledger.js';
import { StockLevelsController } from './stock/stock-levels.controller.js';
import { StockLevels } from './stock/stock-levels.js';
import { StockMovementsController } from './stock/stock-movements.controller.js';
import { StockMovements } from './stock/stock-movements.js';
import { StockNotifier } from './stock/stock-notifier.js';
import { StockViews } from './stock/stock-views.js';
import { MyStockUsagesController, StockUsagesController } from './stock/stock-usages.controller.js';
import { UsageBranch } from './stock/usage-branch.js';
import { Usages } from './stock/usages.js';
import { SupplierReads } from './suppliers/supplier-reads.js';
import { SupplierWrites } from './suppliers/supplier-writes.js';
import { SuppliersController } from './suppliers/suppliers.controller.js';
import { TransferAccess } from './transfers/transfer-access.js';
import { TransferChecks } from './transfers/transfer-checks.js';
import { TransferDtos } from './transfers/transfer-dtos.js';
import { TransferReads } from './transfers/transfer-reads.js';
import { TransferEvents, TransferNotifier } from './transfers/transfer-notifier.js';
import { TransferReceive } from './transfers/transfer-receive.js';
import { TransferSend } from './transfers/transfer-send.js';
import { TransferWrites } from './transfers/transfer-writes.js';
import { MyTransfersController, TransfersController } from './transfers/transfers.controller.js';

// Bounded context `inventory` (ADR-001 · docs/engineering/module-map.md): API Part 6 — the product
// catalogue (categories, products, suppliers, adjustment reasons), stock levels and movements,
// purchases, transfers and counts. add-product-catalogue creates the module (design D1) and adds the
// catalogue's controllers and services group by group; add-stock-levels-usage adds `StockLedger`, the
// stock routes and the port `SalesStockPort` (its design D1); add-stock-transfers adds the transfer routes (P6.TRF.01 – 09, `transfers/`); add-stock-counts adds the count routes (P6.CNT.01 – 08, `counts/`); the other stock parts come with #57 – #59.
// `ProductPickerController` stays first in `controllers`: `GET /v1/products/picker` must be registered
// before any `GET /v1/products/:id`.
// add-purchases adds the purchase routes (P6.PUR.01 – 08, `purchases/`); part A2 adds the post, imports `finance` for
// `Expenses.createAuto` and implements its port `PurchaseLabels`.
// add-product-lines adds the base-seed write-off reason (design D3) and the check that the setting
// `stock.refund_damaged_reason_id` points only at an ACTIVE reason (design D10).
@Module({
  imports: [PlatformModule, PeopleModule, FinanceModule, SchedulingModule],
  controllers: [
    ProductPickerController,
    SupplierPickerController,
    StockLevelsController,
    StockMovementsController,
    StockUsagesController,
    MyStockUsagesController,
    StockAdjustmentsController,
    ProductCategoriesController,
    ProductsController,
    // `GET /v1/suppliers/:id` here must stay below the supplier picker (P6.SUP.02, add-purchases A2), which is
    // listed with the other pickers at the top of this array.
    SuppliersController,
    AdjustmentReasonsController,
    PurchasesController,
    TransfersController,
    MyTransfersController,
    StockCountsController,
  ],
  providers: [
    SalesStockRegistry,
    StockLedgerRepository,
    StockMovementsRepository,
    LevelReconcileRepository,
    ProductPickerRepository,
    ReconcileLevelsJob,
    StockLevelReadsRepository,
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
    ProductCategoriesRepository,
    ProductCategoryReads,
    ProductCategoryWrites,
    ProductsRepository,
    StockSummary,
    ProductCatalog,
    ProductArchiveGuard,
    ProductReads,
    ProductWrites,
    SuppliersRepository,
    SupplierReads,
    SupplierWrites,
    AdjustmentReasonReads,
    AdjustmentReasonWrites,
    WriteOffSetting,
    StockAdjustmentReasonsRepository,
    StockAdjustmentReasonSeed,
    AdjustmentReasons,
    PurchasesRepository,
    PurchaseChecks,
    PurchaseDtos,
    PurchaseWrites,
    PurchasePost,
    PurchaseReads,
    PurchaseCosts,
    SupplierPicker,
    PurchaseLabelsAdapter,
    PurchaseNotifier,
    PurchaseAccess,
    TransfersRepository,
    TransferDtos,
    TransferChecks,
    TransferWrites,
    TransferSend,
    TransferReceive,
    TransferEvents,
    TransferNotifier,
    TransferReads,
    TransferAccess,
    StockCountsRepository,
    InventoryDashboard,
    CountScope,
    CountDto,
    CountReads,
    CountStart,
    CountEntries,
    CountReviews,
    CountPost,
    CountCancel,
    CountEvents,
    CountNotifier,
    CountAccess,
    StockNotifier,
    StockReportRepository,
    StockReport,
  ],
  exports: [
    SalesStockRegistry,
    StockLedger,
    LowStock,
    StockMovements,
    AdjustmentReasons,
    ProductCatalog,
    StockSummary,
    StockReport,
  ],
})
export class InventoryModule implements OnModuleInit {
  constructor(
    private readonly access: StockAccess,
    private readonly transfers: TransferAccess,
    private readonly counts: CountAccess,
    private readonly targets: TargetResolvers,
    private readonly codeTables: CodeTables,
    private readonly runner: TransactionRunner,
    private readonly reasonSeed: StockAdjustmentReasonSeed,
    private readonly settingRefs: SettingRefs,
    private readonly reasons: AdjustmentReasons,
    private readonly purchaseAccess: PurchaseAccess,
    private readonly purchaseLabels: PurchaseLabelsAdapter,
    private readonly purchaseNotifier: PurchaseNotifier,
    private readonly labelsRegistry: PurchaseLabelsRegistry,
    private readonly orSelf: OrSelfResolvers,
    private readonly jobs: Jobs,
    private readonly reconcileJob: ReconcileLevelsJob,
    private readonly reportRegistry: ReportRegistry,
    private readonly stockReport: StockReport,
    private readonly dashboards: DashboardRegistry,
    private readonly inventoryDashboard: InventoryDashboard,
  ) {}

  onModuleInit(): void {
    // add-dashboards design D2: the stock, count and transfer cards.
    this.inventoryDashboard.register(this.dashboards);
    this.access.register(this.targets);
    // add-purchases design D10: the two notifications, after the commit of a send to admin and of a post.
    this.purchaseNotifier.register();
    // add-stock-levels-usage design D11: the nightly comparison of the cache with the ledger, 01:30 Myanmar time.
    this.jobs.register<unknown>(STOCK_RECONCILE_LEVELS, () =>
      this.reconcileJob.run().then(() => undefined),
    );
    this.jobs.schedule(STOCK_RECONCILE_LEVELS, STOCK_RECONCILE_LEVELS_CRON);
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
    this.purchaseAccess.register(this.targets);
    // `finance` declares the port; the description of a purchase expense needs the invoice and the supplier.
    this.labelsRegistry.use(this.purchaseLabels);
    this.transfers.register(this.targets, this.orSelf);
    this.counts.register(this.targets);
    // add-reports-operations design D1: report ⑩ registers itself on the shell of `platform/reports` at start.
    this.stockReport.register(this.reportRegistry);
  }
}
