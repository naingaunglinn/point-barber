import { Module, type OnModuleInit } from '@nestjs/common';

import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { FinanceModule } from '../finance/index.js';
import { PeopleModule } from '../people/index.js';
import { CodeTables, PlatformModule } from '../platform/index.js';
import { DayLock } from './day-lock/day-lock.js';
import { CashOutReasonSeed } from './reasons/cash-out-reason-seed.js';
import { CashOutReasonsRepository } from './repositories/cash-out-reasons.repository.js';
import { DailyClosingsRepository } from './repositories/daily-closings.repository.js';

// Bounded context `cash-closing` (ADR-001 · docs/engineering/module-map.md): Part 7 daily closing,
// cash outs and returns. add-walkin-visit-checkout adds only DayLock, the gate other modules call.
// add-finance-master-lists adds the cash-out reasons and their base-seed step (design D1 · D3); the
// direction cash-closing → finance is the only one allowed.
@Module({
  imports: [PlatformModule, PeopleModule, FinanceModule],
  providers: [DailyClosingsRepository, DayLock, CashOutReasonsRepository, CashOutReasonSeed],
  exports: [DayLock],
})
export class CashClosingModule implements OnModuleInit {
  constructor(
    private readonly codeTables: CodeTables,
    private readonly runner: TransactionRunner,
    private readonly reasonSeed: CashOutReasonSeed,
  ) {}

  onModuleInit(): void {
    // Design D3: after the system expense categories (50), which the transport reason points at.
    this.codeTables.contribute('cash-out reasons', 60, () =>
      this.runner.run((tx) => this.reasonSeed.ensure(tx)),
    );
  }
}
