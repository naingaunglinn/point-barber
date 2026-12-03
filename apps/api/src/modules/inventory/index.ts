// Public surface of the `inventory` module (CG-ARCH-01 · ADR-001 rule 1).
export { InventoryModule } from './inventory.module.js';
export { type AdjustmentReasonRef, AdjustmentReasons } from './reasons/adjustment-reasons.js';
// add-product-catalogue (design D1 · "Shared pieces"): the catalogue reads of #56 – #60 and #57.
export {
  type CatalogueProduct,
  ProductCatalog,
  type SellableProduct,
} from './products/product-catalog.js';
export { type ProductStockSummary, StockSummary } from './products/stock-summary.js';
// add-stock-levels-usage (design D1): the one writer of stock and its callers' shapes, the low-stock rule,
// the state function, and the port `sales` implements.
export {
  type MovementInput,
  type MovementRef,
  MovementShapeError,
  assertMovementShape,
} from './stock/movement-input.js';
export { type LevelRow } from './stock/level-row.js';
export { type Crossing, LowStock } from './stock/low-stock.js';
export {
  type PostResult,
  type PostedMovement,
  type StockPair,
  StockLedger,
} from './stock/stock-ledger.js';
export { StockMovements } from './stock/stock-movements.js';
export { effectiveThreshold, stockState } from './stock/stock-state.js';
export {
  type ReferenceLabel,
  type ReferenceLabelQuery,
  type SalesStockPort,
  SalesStockRegistry,
} from './ports/sales-stock-port.js';
// add-purchases (design D1 · D6): the one definition of a standing post request, for the dashboards of #65.
export { PostRequests } from './repositories/post-requests.js';
// add-reports-operations (design D6): report ⑩ Stock — `StockReport.lowStockCount` is the function behind the
// dashboard tile `low_stock_count` of row 65 (P8-RULE-16).
export { StockReport } from './reports/stock.report.js';
