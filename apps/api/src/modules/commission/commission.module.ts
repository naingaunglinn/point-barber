import { Module } from '@nestjs/common';

import { AssignmentLock } from './repositories/assignment-lock.js';
import { CommissionRegistry } from './ports/commission-registry.js';

// Bounded context `commission` (ADR-001 · docs/engineering/module-map.md): Part 5 commission plans, their
// dated assignment to employees and the month preview. It writes `commission_plans`,
// `commission_plan_tiers` and `employee_commission_plans` only, and imports neither `sales` nor `payroll`:
// they register the ports of `ports/` at start-up (design D1). add-commission-plans A1 holds the shell;
// the services and controllers (and the people / platform imports they need) come with A2 – A6.
@Module({
  providers: [CommissionRegistry, AssignmentLock],
  exports: [CommissionRegistry, AssignmentLock],
})
export class CommissionModule {}
