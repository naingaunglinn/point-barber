// Public surface of the `payroll` module (CG-ARCH-01 · ADR-001 rule 1).
export { type FinalizedRunRef, PayrollLock } from './payroll-lock/payroll-lock.js';
export { PayrollModule } from './payroll.module.js';
export { amountDue, receivableBalance } from './receivables/receivable-balance.js';
export { ReceivableReads } from './receivables/receivable-reads.js';
