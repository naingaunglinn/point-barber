import { Module, type OnModuleInit } from '@nestjs/common';

import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { CommissionModule, CommissionRegistry } from '../commission/index.js';
import { PeopleModule } from '../people/index.js';
import { PayrollInputRegistry } from './inputs/payroll-input-registry.js';
import { CodeTables, PlatformModule, ReportRegistry } from '../platform/index.js';
import { PayrollAssignmentUsage } from './assignment-usage/payroll-assignment-usage.js';
import { PayrollCategories } from './categories/payroll-categories.js';
import { PayrollCategoriesController } from './categories/payroll-categories.controller.js';
import { PayrollLock } from './payroll-lock/payroll-lock.js';
import { CommissionPayrollReport } from './reports/commission-payroll.report.js';
import { ProvisionalCommission } from './reports/provisional-commission.js';
import { PayrollPublishedCommission } from './published-commission/payroll-published-commission.js';
import { ReceivablePresenter } from './receivables/receivable.presenter.js';
import { ReceivableQueries } from './receivables/receivable-queries.js';
import { ReceivableReads } from './receivables/receivable-reads.js';
import { ReceivableRecipients } from './receivables/receivable-recipients.js';
import { ReceivablesController } from './receivables/receivables.controller.js';
import { ReceivablesRepository } from './receivables/receivables.repository.js';
import { Receivables } from './receivables/receivables.service.js';
import { CommissionPayrollReportRepository } from './repositories/commission-payroll-report.repository.js';
import { PayrollCategoriesRepository } from './repositories/payroll-categories.repository.js';
import { PayrollRunsRepository } from './repositories/payroll-runs.repository.js';
import { PayrollCalcRepository } from './repositories/payroll-calc.repository.js';
import { PayrollCalcInputs } from './runs/payroll-calc-inputs.js';
import { PayrollCalculation } from './runs/payroll-calculation.js';
import { PayrollRunRecipients } from './runs/payroll-run-recipients.js';
import { PayrollRunsController } from './runs/payroll-runs.controller.js';
import { PayrollRuns } from './runs/payroll-runs.service.js';
import { SalariesRepository } from './repositories/salaries.repository.js';
import { SalariesController } from './salaries/salaries.controller.js';
import { Salaries } from './salaries/salaries.service.js';
import { SalaryReads } from './salaries/salary-reads.js';
import { PayrollCategorySeed } from './seed/payroll-category-seed.js';

// Bounded context `payroll` (ADR-001 · docs/engineering/module-map.md): Part 5 salaries, payroll runs,
// payslips, receivables. add-walkin-visit-checkout adds only PayrollLock, the gate other modules call.
// `commission` imports nothing of `payroll`: `payroll` registers the class as the `PayrollLockPort` at
// start-up (add-commission-plans design D1).
@Module({
  imports: [PeopleModule, PlatformModule, CommissionModule],
  controllers: [
    ReceivablesController,
    PayrollRunsController,
    SalariesController,
    PayrollCategoriesController,
  ],
  providers: [
    PayrollRunsRepository,
    PayrollCalcRepository,
    PayrollCalcInputs,
    PayrollCalculation,
    PayrollRunRecipients,
    PayrollRuns,
    PayrollCategoriesRepository,
    PayrollCategories,
    PayrollCategorySeed,
    SalariesRepository,
    Salaries,
    SalaryReads,
    PayrollLock,
    PayrollAssignmentUsage,
    PayrollPublishedCommission,
    PayrollInputRegistry,
    CommissionPayrollReportRepository,
    ProvisionalCommission,
    CommissionPayrollReport,
    ReceivablesRepository,
    ReceivablePresenter,
    ReceivableQueries,
    ReceivableReads,
    ReceivableRecipients,
    Receivables,
  ],
  exports: [
    PayrollCategories,
    PayrollLock,
    PayrollInputRegistry,
    PayrollRuns,
    ReceivableReads,
    SalaryReads,
  ],
})
export class PayrollModule implements OnModuleInit {
  constructor(
    private readonly commission: CommissionRegistry,
    private readonly lock: PayrollLock,
    private readonly usage: PayrollAssignmentUsage,
    private readonly published: PayrollPublishedCommission,
    private readonly codeTables: CodeTables,
    private readonly runner: TransactionRunner,
    private readonly categorySeed: PayrollCategorySeed,
    private readonly reportRegistry: ReportRegistry,
    private readonly commissionPayrollReport: CommissionPayrollReport,
  ) {}

  onModuleInit(): void {
    this.commission.useLock(this.lock);
    this.commission.useUsage(this.usage);
    this.commission.usePublished(this.published);
    // add-reports-operations design D3: report ⑦ (private) on the shell of `platform/reports`.
    this.commissionPayrollReport.register(this.reportRegistry);
    // add-salaries-pay-tab design D8: after the payment methods (30), before the stock adjustment reasons (35).
    this.codeTables.contribute('payroll categories', 31, () =>
      this.runner.run((tx) => this.categorySeed.ensure(tx)),
    );
  }
}
