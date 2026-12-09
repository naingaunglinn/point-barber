import { Module, type OnModuleInit } from '@nestjs/common';

import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { PeopleModule } from '../people/index.js';
import { CodeTables, DashboardRegistry, PlatformModule } from '../platform/index.js';
import { Earnings } from './earnings/earnings.js';
import { EarningsController } from './earnings/earnings.controller.js';
import { Commission } from './estimate/commission.js';
import { CommissionDashboard } from './dashboard/commission-dashboard.js';
import { OwnEarningsGate } from './own-earnings-gate.js';
import { CommissionAssignmentReads } from './assignments/commission-assignment-reads.js';
import { CommissionAssignments } from './assignments/commission-assignments.js';
import { EmployeeCommissionPlansController } from './assignments/employee-commission-plans.controller.js';
import { CommissionPlanLifecycle } from './plans/commission-plan-lifecycle.js';
import { CommissionPlanReads } from './plans/commission-plan-reads.js';
import { CommissionPlanSeed } from './plans/commission-plan-seed.js';
import { CommissionPlanUpdates } from './plans/commission-plan-updates.js';
import { CommissionPlanWrites } from './plans/commission-plan-writes.js';
import { CommissionPlansController } from './plans/commission-plans.controller.js';
import { CommissionPreviewController } from './preview/commission-preview.controller.js';
import { CommissionPreview } from './preview/commission-preview.js';
import { CommissionRegistry } from './ports/commission-registry.js';
import { AssignmentLock } from './repositories/assignment-lock.js';
import { CommissionPlansRepository } from './repositories/commission-plans.repository.js';
import { EmployeeCommissionPlansRepository } from './repositories/employee-commission-plans.repository.js';

// Bounded context `commission` (ADR-001 · docs/engineering/module-map.md): Part 5 commission plans, their
// dated assignment to employees and the month preview. It writes `commission_plans`,
// `commission_plan_tiers` and `employee_commission_plans` only, and imports neither `sales` nor `payroll`:
// they register the ports of `ports/` at start-up (design D1). A2 adds the plan list and create and the
// base-seed step `commission plans` (order 50, after the cancel reasons 40). A6 adds the month preview
// (P5.CMS.01) and exports `CommissionPlanReads` (`assignmentOn`, `assignmentsInPeriod`) for rows 50 and 53.
@Module({
  imports: [PlatformModule, PeopleModule],
  controllers: [
    CommissionPlansController,
    EmployeeCommissionPlansController,
    CommissionPreviewController,
    EarningsController,
  ],
  providers: [
    CommissionRegistry,
    AssignmentLock,
    CommissionPlansRepository,
    EmployeeCommissionPlansRepository,
    CommissionAssignmentReads,
    CommissionAssignments,
    CommissionPlanSeed,
    CommissionPlanReads,
    CommissionPlanWrites,
    CommissionPlanUpdates,
    CommissionPlanLifecycle,
    CommissionPreview,
    Commission,
    OwnEarningsGate,
    Earnings,
    CommissionDashboard,
  ],
  exports: [
    CommissionRegistry,
    AssignmentLock,
    CommissionPlanReads,
    Commission,
    OwnEarningsGate,
    Earnings,
  ],
})
export class CommissionModule implements OnModuleInit {
  constructor(
    private readonly codeTables: CodeTables,
    private readonly runner: TransactionRunner,
    private readonly seed: CommissionPlanSeed,
    private readonly dashboards: DashboardRegistry,
    private readonly dashboard: CommissionDashboard,
  ) {}

  onModuleInit(): void {
    // add-dashboards design D5: the *My day* earnings section, registered here so `platform` imports nothing of us.
    this.dashboard.register(this.dashboards);
    this.codeTables.contribute('commission plans', 50, () =>
      this.runner.run((tx) => this.seed.ensure(tx)),
    );
  }
}
