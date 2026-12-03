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
export { type PurchaseLabels, PurchaseLabelsRegistry } from './ports/purchase-labels-port.js';
export { type StarterCategoryIds, StarterCategories } from './seed/starter-categories.js';
