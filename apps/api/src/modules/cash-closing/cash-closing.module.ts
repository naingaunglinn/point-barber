import { Module, type OnModuleInit } from '@nestjs/common';

import { TargetResolvers } from '../../common/access/resolvers.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { CashOutDatesRegistry, FinanceModule } from '../finance/index.js';
import { PeopleModule } from '../people/index.js';
import { CodeTables, DashboardRegistry, Jobs, PlatformModule } from '../platform/index.js';
import { CashClosingDashboard } from './dashboard/cash-closing-dashboard.js';
import { CashOutDatesAdapter } from './closings/cash-out-dates-adapter.js';
import { DailyClosings } from './closings/daily-closings.js';
import { CashOutNotifier } from './events/cash-out-notifier.js';
import { MonthEndMustReturn } from './jobs/month-end-must-return.js';
import { CashMovements } from './cash-outs/cash-movements.js';
import { CashOutAccess } from './cash-outs/cash-out-access.js';
import { CashOutPresenter } from './cash-outs/cash-out-presenter.js';
import { CashOutReads } from './cash-outs/cash-out-reads.js';
import { CashOutWrites } from './cash-outs/cash-out-writes.js';
import { CashOutsController } from './cash-outs/cash-outs.controller.js';
import { CashReturnWrites } from './cash-outs/cash-return-writes.js';
import { CashReturnReads } from './cash-outs/cash-return-reads.js';
import { DayLock } from './day-lock/day-lock.js';
import { ReceivableLedgerRegistry } from './ports/receivable-ledger.js';
import { CashOutReasons } from './reasons/cash-out-reasons.js';
import { CashOutReasonSeed } from './reasons/cash-out-reason-seed.js';
import { CashOutReasonsRepository } from './repositories/cash-out-reasons.repository.js';
import { CashOutsRepository } from './repositories/cash-outs.repository.js';
import { CashReturnsRepository } from './repositories/cash-returns.repository.js';
import { DailyClosingsRepository } from './repositories/daily-closings.repository.js';

const MONTH_END_MUST_RETURN = 'closing.month_end_must_return';
const MONTH_END_CRON = '0 1 * * *';

// Bounded context `cash-closing` (ADR-001 · docs/engineering/module-map.md): Part 7 daily closing,
// cash outs and returns. add-walkin-visit-checkout adds only DayLock, the gate other modules call.
// add-finance-master-lists adds the cash-out reasons and their base-seed step (design D1 · D3); the
// direction cash-closing → finance is the only one allowed.
@Module({
  imports: [PlatformModule, PeopleModule, FinanceModule],
  controllers: [CashOutsController],
  providers: [
    CashClosingDashboard,
    CashMovements,
    CashOutAccess,
    CashOutDatesAdapter,
    CashOutNotifier,
    CashOutPresenter,
    CashOutReads,
    CashOutReasonSeed,
    CashOutReasons,
    CashOutReasonsRepository,
    CashOutsRepository,
    CashOutWrites,
    CashReturnReads,
    CashReturnWrites,
    CashReturnsRepository,
    DailyClosings,
    DailyClosingsRepository,
    DayLock,
    MonthEndMustReturn,
    ReceivableLedgerRegistry,
  ],
  exports: [CashMovements, CashOutReasons, DailyClosings, DayLock, ReceivableLedgerRegistry],
})
export class CashClosingModule implements OnModuleInit {
  constructor(
    private readonly codeTables: CodeTables,
    private readonly runner: TransactionRunner,
    private readonly reasonSeed: CashOutReasonSeed,
    private readonly dates: CashOutDatesAdapter,
    private readonly datesRegistry: CashOutDatesRegistry,
    private readonly access: CashOutAccess,
    private readonly targets: TargetResolvers,
    private readonly notifier: CashOutNotifier,
    private readonly jobs: Jobs,
    private readonly monthEnd: MonthEndMustReturn,
    private readonly dashboards: DashboardRegistry,
    private readonly cashDashboard: CashClosingDashboard,
  ) {}

  onModuleInit(): void {
    // add-dashboards design D2: the must-return and days-not-closed cards.
    this.cashDashboard.register(this.dashboards);
    // The port `CashOutDates` that `finance` declares (design D1 · CG-ARCH-04).
    this.datesRegistry.use(this.dates);
    this.access.register(this.targets);
    this.notifier.register();
    // ADR-002 · design D9: nightly at 01:00 Myanmar time; the dead letter of this queue raises `job.failed`.
    this.jobs.register(MONTH_END_MUST_RETURN, async () => {
      await this.monthEnd.run();
    });
    this.jobs.schedule(MONTH_END_MUST_RETURN, MONTH_END_CRON);
    // Design D3: after the system expense categories (50), which the transport reason points at.
    this.codeTables.contribute('cash-out reasons', 60, () =>
      this.runner.run((tx) => this.reasonSeed.ensure(tx)),
    );
  }
}
