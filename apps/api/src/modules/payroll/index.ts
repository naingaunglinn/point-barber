// Public surface of the `payroll` module (CG-ARCH-01 · ADR-001 rule 1).
export { PayrollCategories } from './categories/payroll-categories.js';
export type { PayrollCategoryRow } from './repositories/payroll-categories.repository.js';
export * from './inputs/payroll-input-ports.js';
export * from './inputs/payroll-input-limits.js';
export { PayrollInputRegistry } from './inputs/payroll-input-registry.js';
export { type FinalizedRunRef, PayrollLock } from './payroll-lock/payroll-lock.js';
export { PayrollModule } from './payroll.module.js';
export { amountDue, receivableBalance } from './receivables/receivable-balance.js';
export { PayrollRuns } from './runs/payroll-runs.service.js';
export { ReceivableReads } from './receivables/receivable-reads.js';
export { type SalaryReadRow, SalaryReads } from './salaries/salary-reads.js';
export { type ProrationRow, SalaryProration } from './salaries/salary-proration.js';
