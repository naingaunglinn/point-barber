// Public surface of the `finance` module (CG-ARCH-01 · ADR-001 rule 1).
export { FinanceModule } from './finance.module.js';
export {
  type CreateAutoInput,
  Expenses,
  type PostCashOutInput,
  type PostCashReturnReversalInput,
  type PostMustReturnInput,
  type ReplaceCashOutInput,
  purchaseDescription,
} from './expenses/expenses.js';
export {
  type CashOutDates,
  CashOutDatesRegistry,
  type CashOutOrigin,
} from './ports/cash-out-dates-port.js';
export {
  type CashClosingPnlReads,
  CashClosingPnlRegistry,
  type MonthRevenueFigures,
  type PayrollCoverage,
  PayrollCoverageRegistry,
  type RevenueFigures,
  type SalesRevenueReads,
  SalesRevenueRegistry,
} from './ports/pnl-ports.js';
export { type PurchaseLabels, PurchaseLabelsRegistry } from './ports/purchase-labels-port.js';
export { type StarterCategoryIds, StarterCategories } from './seed/starter-categories.js';
export { type ExpenseReads, PnlExpenseReads } from './pnl/pnl-expense-reads.js';
export type {
  CashOutOrigins,
  CategoryColumns,
  ExpenseGroup,
  IncomeGroup,
  PnlCompleteness,
  PnlScope,
  ReversalRow,
} from './pnl/pnl-types.js';
