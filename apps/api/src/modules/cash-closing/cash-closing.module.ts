import { Module, type OnModuleInit } from '@nestjs/common';

import { TargetResolvers } from '../../common/access/resolvers.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { CashOutDatesRegistry, FinanceModule } from '../finance/index.js';
import { PeopleModule } from '../people/index.js';
import { CodeTables, PlatformModule } from '../platform/index.js';
import { CashOutDatesAdapter } from './closings/cash-out-dates-adapter.js';
import { DailyClosings } from './closings/daily-closings.js';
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

// Bounded context `cash-closing` (ADR-001 · docs/engineering/module-map.md): Part 7 daily closing,
// cash outs and returns. add-walkin-visit-checkout adds only DayLock, the gate other modules call.
// add-finance-master-lists adds the cash-out reasons and their base-seed step (design D1 · D3); the
// direction cash-closing → finance is the only one allowed.
@Module({
  imports: [PlatformModule, PeopleModule, FinanceModule],
  controllers: [CashOutsController],
  providers: [
    CashOutAccess,
    CashOutDatesAdapter,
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
    ReceivableLedgerRegistry,
  ],
  exports: [CashOutReasons, DailyClosings, DayLock, ReceivableLedgerRegistry],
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
  ) {}

  onModuleInit(): void {
    // The port `CashOutDates` that `finance` declares (design D1 · CG-ARCH-04).
    this.datesRegistry.use(this.dates);
    this.access.register(this.targets);
    // Design D3: after the system expense categories (50), which the transport reason points at.
    this.codeTables.contribute('cash-out reasons', 60, () =>
      this.runner.run((tx) => this.reasonSeed.ensure(tx)),
    );
  }
}
