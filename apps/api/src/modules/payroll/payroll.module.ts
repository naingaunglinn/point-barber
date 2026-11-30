import { Module } from '@nestjs/common';

import { PeopleModule } from '../people/index.js';
import { PayrollLock } from './payroll-lock/payroll-lock.js';
import { ReceivablePresenter } from './receivables/receivable.presenter.js';
import { ReceivableQueries } from './receivables/receivable-queries.js';
import { ReceivableReads } from './receivables/receivable-reads.js';
import { ReceivablesController } from './receivables/receivables.controller.js';
import { ReceivablesRepository } from './receivables/receivables.repository.js';
import { PayrollRunsRepository } from './repositories/payroll-runs.repository.js';

// Bounded context `payroll` (ADR-001 · docs/engineering/module-map.md): Part 5 salaries, payroll runs,
// payslips, receivables. add-walkin-visit-checkout adds only PayrollLock, the gate other modules call.
@Module({
  imports: [PeopleModule],
  controllers: [ReceivablesController],
  providers: [
    PayrollRunsRepository,
    PayrollLock,
    ReceivablesRepository,
    ReceivablePresenter,
    ReceivableQueries,
    ReceivableReads,
  ],
  exports: [PayrollLock, ReceivableReads],
})
export class PayrollModule {}
