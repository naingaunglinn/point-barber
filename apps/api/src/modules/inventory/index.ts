// Public surface of the `inventory` module (CG-ARCH-01 · ADR-001 rule 1).
export { InventoryModule } from './inventory.module.js';
export { AdjustmentReasons } from './reasons/adjustment-reasons.js';
// add-stock-levels-usage (design D1): the port `sales` implements.
export {
  type ReferenceLabel,
  type ReferenceLabelQuery,
  type SalesStockPort,
  SalesStockRegistry,
} from './ports/sales-stock-port.js';
