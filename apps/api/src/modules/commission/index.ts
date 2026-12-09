// Public surface of the `commission` module (CG-ARCH-01 · ADR-001 rule 1): other modules import only from
// here. `payroll` and `sales` register their ports through `CommissionRegistry`.
export { AssignmentLock, assignmentLockKey } from './repositories/assignment-lock.js';
export { CommissionModule } from './commission.module.js';
export type {
  AssignmentUsage,
  CommissionableRequest,
  CommissionableSales,
  PayrollLockPort,
  PublishedCommission,
  PublishedCommissionFigure,
  PublishedCommissionQuery,
} from './ports/commission-ports.js';
export { PAYROLL_LOCK_PORT } from './ports/commission-ports.js';
export { CommissionRegistry } from './ports/commission-registry.js';
export { type ActiveAssignment } from './plans/active-assignment.js';
export { CommissionPlanReads } from './plans/commission-plan-reads.js';
export { Commission, type EstimateInput } from './estimate/commission.js';
export { OwnEarningsGate } from './own-earnings-gate.js';
export { Earnings } from './earnings/earnings.js';
export { CommissionPreview, type CommissionPreviewResult } from './preview/commission-preview.js';
