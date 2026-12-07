// Public surface of the `sales` module (CG-ARCH-01 · ADR-001 rule 1): other modules import only from
// here.
export { SalesModule } from './sales.module.js';
export { PaymentMethodSeed } from './seed/payment-method-seed.js';
export { PilotPaymentMethods } from './pilot/pilot-payment-methods.js';
export { type ActionRights, saleActions } from './actions/sale-actions.js';
export { DiscountCodes } from './discounts/discount-codes.js';
export { SaleEventCollector } from './events/sale-event-collector.js';
export { type WalkinParties, saleEvents, walkinRooms } from './events/sale-events.js';
export { SaleLines } from './lines/sale-lines.js';
export { SALE_ITEM_ADD, SALE_ITEM_REMOVE, Sales, assertSaleOpen } from './lines/sales.js';
export { assertLateEntryOrder, enteredTime } from './late-entry/late-entry-times.js';
export {
  type VisitForSale,
  type VisitsPort,
  isPhoneUnavailableRecorder,
} from './ports/visits-port.js';
export { defaultCollectorOf } from './payments/default-collector.js';
export { VisitsRegistry } from './ports/visits-registry.js';
export type { SaleRow } from './repositories/sales.repository.js';
export { type SaleViewer, SaleView } from './view/sale-view.js';
export { SaleViewers } from './view/sale-viewers.js';
export {
  PAYMENT_ADD,
  PAYMENT_COLLECTOR_CHANGE,
  PAYMENT_VOID,
  Payments,
  toPaymentMethodDto,
} from './payments/payments.js';
export { CollectorList } from './collectors/collector-list.js';
export { PaymentMethods } from './payments/payment-methods.js';
export { RefundCaps } from './refunds/refund-caps.js';
export { REFUND_CREATE, Refunds } from './refunds/refunds.js';
export type { PaymentMethodListRow } from './repositories/payment-methods.repository.js';
export { RefundsRepository } from './repositories/refunds.repository.js';
export {
  ADJUSTMENT_CREATE,
  PAYMENT_REFERENCE_CORRECT,
  SALE_CUSTOMER_SET,
  SALE_DIFFERENCE_CREATE,
} from './adjustments/adjustment-actions.js';
export {
  type EffectiveItem,
  type EffectivePayment,
  EffectiveSale,
  type EffectiveSaleFigures,
} from './effective/effective-sale.js';
export {
  type AdjustmentRow,
  SaleAdjustmentsRepository,
} from './repositories/sale-adjustments.repository.js';
export { CHANGE_RETURN_REASON, SALE_FINISH, SalesFinish } from './finish/sales-finish.js';
export { RECEIPT_RENDER, type ReceiptRenderData } from './receipts/receipt-render.job.js';
export {
  type ReceiptDocument,
  ReceiptFiles,
  type ReceiptFileSet,
} from './receipts/receipt-files.js';
export { type ReceiptSource, ReceiptViews } from './receipts/receipt-views.js';
export { type ReceiptFile, type ReceiptFormat, ReceiptReads } from './receipts/receipt-reads.js';
export {
  type RevenueBreakdown,
  type RevenueBreakdownInput,
  type RevenueBreakdownRow,
  SalesRevenue,
} from './revenue/sales-revenue.js';
export { type SalesReportInput, SalesReport } from './reports/sales.report.js';
export {
  type BarberFigures,
  BarberPerformance,
  type BarberPerformanceInput,
  type BarberPerformanceResult,
} from './reports/barber-performance.report.js';
export { DiscountsRefundsReport } from './reports/discounts-refunds.report.js';
export { PaymentsReport } from './reports/payments.report.js';
