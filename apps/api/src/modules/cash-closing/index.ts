// Public surface of the `cash-closing` module (CG-ARCH-01 · ADR-001 rule 1).
export { CashClosingModule } from './cash-closing.module.js';
export { type ClosedDay, DayLock } from './day-lock/day-lock.js';
export * from './rules/cash-out-rules.js';
export { DailyClosings, type OpenDay } from './closings/daily-closings.js';
export {
  type IssueForCashOutInput,
  ReceivableLedger,
  ReceivableLedgerRegistry,
} from './ports/receivable-ledger.js';
export { CashOutReasons, type CashOutReasonRow } from './reasons/cash-out-reasons.js';
export { CashMovements, type DayFigures, type DayLines } from './cash-outs/cash-movements.js';
