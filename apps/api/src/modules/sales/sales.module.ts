import { Module, type OnModuleInit } from '@nestjs/common';

import { OrSelfResolvers, TargetResolvers } from '../../common/access/resolvers.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { BookingModule, Customers, VisitCustomersRegistry } from '../booking/index.js';
import { CashClosingModule } from '../cash-closing/index.js';
import { CatalogModule } from '../catalog/index.js';
import { FinanceModule, SalesRevenueRegistry } from '../finance/index.js';
import { CommissionModule, CommissionRegistry } from '../commission/index.js';
import { InventoryModule, SalesStockRegistry } from '../inventory/index.js';
import { PayrollInputRegistry, PayrollModule } from '../payroll/index.js';
import { BranchUsage, PeopleModule } from '../people/index.js';
import {
  CodeTables,
  DashboardRegistry,
  Jobs,
  PlatformModule,
  ReportRegistry,
  SearchPorts,
} from '../platform/index.js';
import { SchedulingModule } from '../scheduling/index.js';
import { CollectorList } from './collectors/collector-list.js';
import { SaleAccess } from './access/sale-access.js';
import { SalesDashboard } from './dashboard/sales-dashboard.js';
import { SaleEventCollector } from './events/sale-event-collector.js';
import { AdjustmentsController } from './adjustments/adjustments.controller.js';
import { Adjustments } from './adjustments/adjustments.js';
import { SaleCommissionBase } from './commission/sale-commission-base.js';
import { SaleCommissionEstimate } from './commission/sale-commission-estimate.js';
import { SalesCommissionableSales } from './commissionable/sales-commissionable-sales.js';
import { SalesCustomerActivity } from './customer-activity/sales-customer-activity.js';
import { SalesVisitCustomers } from './customer-activity/sales-visit-customers.js';
import { ReceiptNumbers } from './finish/receipt-numbers.js';
import { SalesFinish } from './finish/sales-finish.js';
import { ProductSales } from './lines/product-sales.js';
import { SaleLines } from './lines/sale-lines.js';
import { Sales } from './lines/sales.js';
import { PaymentMethods } from './payments/payment-methods.js';
import { Payments } from './payments/payments.js';
import { EffectiveSale } from './effective/effective-sale.js';
import { PaymentMethodReads } from './payment-methods/payment-method-reads.js';
import { PaymentMethodWrites } from './payment-methods/payment-method-writes.js';
import { PaymentMethodsController } from './payment-methods/payment-methods.controller.js';
import { ReceiptBarbers } from './receipts/receipt-barbers.js';
import { ReceiptFiles } from './receipts/receipt-files.js';
import { ReceiptList } from './receipts/receipt-list.js';
import { ReceiptLogo } from './receipts/receipt-logo.js';
import { ReceiptLookup } from './receipts/receipt-lookup.js';
import { ReceiptReads } from './receipts/receipt-reads.js';
import { ReceiptRenderHandler } from './receipts/receipt-render.handler.js';
import { RECEIPT_RENDER, type ReceiptRenderData } from './receipts/receipt-render.job.js';
import { ReceiptViews } from './receipts/receipt-views.js';
import { ReceiptsController } from './receipts/receipts.controller.js';
import { VisitsRegistry } from './ports/visits-registry.js';
import { RefundAccess } from './refunds/refunds.access.js';
import { RefundsController } from './refunds/refunds.controller.js';
import { Refunds } from './refunds/refunds.js';
import { CommissionableSalesRepository } from './repositories/commissionable-sales.repository.js';
import { CustomerActivityRepository } from './repositories/customer-activity.repository.js';
import { DiscountRequestsRepository } from './repositories/discount-requests.repository.js';
import { PaymentMethodsRepository } from './repositories/payment-methods.repository.js';
import { PaymentsRepository } from './repositories/payments.repository.js';
import { SaleAdjustmentsRepository } from './repositories/sale-adjustments.repository.js';
import { ReceiptListRepository } from './repositories/receipt-list.repository.js';
import { RefundsRepository } from './repositories/refunds.repository.js';
import { SaleItemsRepository } from './repositories/sale-items.repository.js';
import { SaleSearchRepository } from './repositories/sale-search.repository.js';
import { SalesRepository } from './repositories/sales.repository.js';
import { DiscountCodes } from './discounts/discount-codes.js';
import { DiscountCodesController } from './discounts/discount-codes.controller.js';
import { DiscountCodesRepository } from './repositories/discount-codes.repository.js';
import { SalesRevenueRepository } from './repositories/sales-revenue.repository.js';
import { BarberPerformance } from './reports/barber-performance.report.js';
import { SalesReport } from './reports/sales.report.js';
import { SalesReportRepository } from './repositories/sales-report.repository.js';
import { SalesRevenueBreakdownRepository } from './repositories/sales-revenue-breakdown.repository.js';
import { DiscountsRefundsReport } from './reports/discounts-refunds.report.js';
import { PaymentsReport } from './reports/payments.report.js';
import { BarberPerformanceRepository } from './repositories/barber-performance.repository.js';
import { DiscountsRefundsReportRepository } from './repositories/discounts-refunds-report.repository.js';
import { PaymentsReportRepository } from './repositories/payments-report.repository.js';
import { SalesStockRepository } from './repositories/sales-stock.repository.js';
import { SalesRevenue } from './revenue/sales-revenue.js';
import { SalesController } from './sales.controller.js';
import { PaymentMethodSeed } from './seed/payment-method-seed.js';
import { SalesStockAdapter } from './stock/sales-stock-adapter.js';
import { SaleView } from './view/sale-view.js';
import { SaleViewers } from './view/sale-viewers.js';
import { PilotPaymentMethods } from './pilot/pilot-payment-methods.js';
import { SalesPayrollInputs } from './payroll-inputs/sales-payroll-inputs.js';
import { PayrollInputsRepository } from './repositories/payroll-inputs.repository.js';

// Bounded context `sales` (ADR-001 · docs/engineering/module-map.md): sales, sale items, receipt
// counters, payment methods, payments, refunds. It builds on people (the company), platform and
// booking (the customer of a FINISH, and booking's port of last_visit_at); its
// part of the base seed — the system payment methods — joins sync.code_tables right after people's
// base seed, the way people registers its steps. Its entity loaders and actor sets join the access
// registries at start-up (design D2).
@Module({
  imports: [
    PlatformModule,
    PeopleModule,
    BookingModule,
    CatalogModule,
    CashClosingModule,
    FinanceModule,
    CommissionModule,
    PayrollModule,
    SchedulingModule,
    InventoryModule,
  ],
  controllers: [
    SalesController,
    PaymentMethodsController,
    AdjustmentsController,
    ReceiptsController,
    DiscountCodesController,
    RefundsController,
  ],
  providers: [
    PaymentMethodsRepository,
    PaymentMethodReads,
    PaymentMethodWrites,
    PaymentMethods,
    DiscountCodesRepository,
    DiscountCodes,
    SalesRepository,
    SaleItemsRepository,
    DiscountRequestsRepository,
    PaymentsRepository,
    RefundsRepository,
    SaleAdjustmentsRepository,
    EffectiveSale,
    Adjustments,
    ReceiptListRepository,
    CustomerActivityRepository,
    SalesStockRepository,
    SalesStockAdapter,
    PaymentMethodSeed,
    SalesCustomerActivity,
    SalesVisitCustomers,
    VisitsRegistry,
    Sales,
    SaleEventCollector,
    SaleLines,
    ProductSales,
    SaleView,
    Payments,
    CollectorList,
    ReceiptNumbers,
    SalesFinish,
    ReceiptFiles,
    ReceiptLogo,
    ReceiptViews,
    ReceiptRenderHandler,
    ReceiptReads,
    ReceiptBarbers,
    ReceiptList,
    ReceiptLookup,
    SaleViewers,
    SaleAccess,
    Refunds,
    RefundAccess,
    PilotPaymentMethods,
    BarberPerformanceRepository,
    BarberPerformance,
    SalesReportRepository,
    SalesRevenueBreakdownRepository,
    SalesReport,
    SalesDashboard,
    PaymentsReportRepository,
    PaymentsReport,
    DiscountsRefundsReportRepository,
    DiscountsRefundsReport,
    SaleSearchRepository,
    PayrollInputsRepository,
    SalesPayrollInputs,
    SalesRevenue,
    SalesRevenueRepository,
    CommissionableSalesRepository,
    SalesCommissionableSales,
    SaleCommissionBase,
    SaleCommissionEstimate,
  ],
  exports: [
    PaymentMethodSeed,
    PaymentMethods,
    VisitsRegistry,
    Sales,
    SaleEventCollector,
    SaleLines,
    ProductSales,
    SaleView,
    SaleViewers,
    EffectiveSale,
    SaleAdjustmentsRepository,
    Payments,
    RefundsRepository,
    SalesFinish,
    SalesRevenue,
    PilotPaymentMethods,
    BarberPerformance,
    SalesReport,
  ],
})
export class SalesModule implements OnModuleInit {
  constructor(
    private readonly codeTables: CodeTables,
    private readonly runner: TransactionRunner,
    private readonly paymentMethods: PaymentMethodSeed,
    private readonly customers: Customers,
    private readonly customerActivity: SalesCustomerActivity,
    private readonly visitCustomers: SalesVisitCustomers,
    private readonly visitCustomersRegistry: VisitCustomersRegistry,
    private readonly jobs: Jobs,
    private readonly receiptRender: ReceiptRenderHandler,
    private readonly access: SaleAccess,
    private readonly refundAccess: RefundAccess,
    private readonly targets: TargetResolvers,
    private readonly orSelf: OrSelfResolvers,
    private readonly usage: BranchUsage,
    private readonly sales: SalesRepository,
    private readonly salesStock: SalesStockRegistry,
    private readonly salesStockAdapter: SalesStockAdapter,
    private readonly reportRegistry: ReportRegistry,
    private readonly barberPerformance: BarberPerformance,
    private readonly salesReport: SalesReport,
    private readonly paymentsReport: PaymentsReport,
    private readonly discountsRefundsReport: DiscountsRefundsReport,
    private readonly searchPorts: SearchPorts,
    private readonly saleSearch: SaleSearchRepository,
    private readonly payrollInputs: PayrollInputRegistry,
    private readonly salesPayrollInputs: SalesPayrollInputs,
    private readonly revenue: SalesRevenue,
    private readonly revenueRegistry: SalesRevenueRegistry,
    private readonly commission: CommissionRegistry,
    private readonly commissionable: SalesCommissionableSales,
    private readonly dashboards: DashboardRegistry,
    private readonly salesDashboard: SalesDashboard,
  ) {}

  onModuleInit(): void {
    // add-dashboards design D2: the discount-requests card, approval type and *My day* count.
    this.salesDashboard.register(this.dashboards);
    // booking declares the port of last_visit_at; sales owns the finished sales (design D1).
    this.customers.useActivity(this.customerActivity);
    // report ⑨'s customer members (add-reports-operations 3.3): booking declares the port, sales answers it.
    this.visitCustomersRegistry.use(this.visitCustomers);
    // After people's 'base seed' (20), which creates the company row.
    this.codeTables.contribute('payment methods', 30, () =>
      this.runner.run((tx) => this.paymentMethods.ensure(tx)),
    );
    // One receipt at a time: the renderer draws one page at a time anyway (ADR-013 decision 7).
    this.jobs.register<ReceiptRenderData>(
      RECEIPT_RENDER,
      (data, attempt) => this.receiptRender.handle(data, attempt),
      { localConcurrency: 1 },
    );
    this.access.register(this.targets, this.orSelf);
    this.refundAccess.register(this.targets);
    // add-branch-management: a branch with an OPEN sale cannot be deactivated (P1-RULE-09 · owner
    // BR2 · design D1) — people counts through its registry and never imports sales.
    this.usage.register('open_sales', (tx, branchId) => this.sales.openAt(tx, branchId));
    // add-stock-levels-usage design D1 (SL4): `inventory` declares the port, `sales` implements it.
    this.salesStock.use(this.salesStockAdapter);
    // add-reports-sales design D1: a report is registered at module start by the module that owns its data.
    this.salesReport.register(this.reportRegistry);
    this.barberPerformance.register(this.reportRegistry);
    this.paymentsReport.register(this.reportRegistry);
    this.discountsRefundsReport.register(this.reportRegistry);
    // add-global-search design D1: `platform` declares the ports, `sales` answers the sales group.
    this.searchPorts.useSales(this.saleSearch);
    // add-payroll-runs design D1: `payroll` declares `SalesInputs`, `sales` implements and registers it.
    this.payrollInputs.useSales(this.salesPayrollInputs);
    // add-pnl design D1 · D2: `finance` declares the port `SalesRevenueReads`, `sales` implements it.
    this.revenueRegistry.use(this.revenue);
    // add-commission-plans design D1: `commission` declares the port, `sales` answers the preview base (D6).
    this.commission.useSales(this.commissionable);
  }
}
