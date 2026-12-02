// Public surface of the `cash-closing` module (CG-ARCH-01 · ADR-001 rule 1).
export { CashClosingModule } from './cash-closing.module.js';
export { type ClosedDay, DayLock } from './day-lock/day-lock.js';
export * from './rules/cash-out-rules.js';
