import { Module, type OnModuleInit } from '@nestjs/common';

import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { PeopleModule } from '../people/index.js';
import { CodeTables, PlatformModule } from '../platform/index.js';
import { Expenses } from './expenses/expenses.js';
import { CashOutDatesRegistry } from './ports/cash-out-dates-port.js';
import {
  CashClosingPnlRegistry,
  PayrollCoverageRegistry,
  SalesRevenueRegistry,
} from './ports/pnl-ports.js';
import { PnlExpenseReads } from './pnl/pnl-expense-reads.js';
import { PnlRepository } from './repositories/pnl.repository.js';
import { PurchaseLabelsRegistry } from './ports/purchase-labels-port.js';
import { ExpenseCategoriesRepository } from './repositories/expense-categories.repository.js';
import { ExpensesRepository } from './repositories/expenses.repository.js';
import { IncomeCategoriesRepository } from './repositories/income-categories.repository.js';
import { StarterCategories } from './seed/starter-categories.js';
import { SystemCategorySeed } from './seed/system-category-seed.js';

// Bounded context `finance` (ADR-001 · docs/engineering/module-map.md): Part 7 expenses, manual incomes
// and the P&L. add-finance-master-lists creates it with the expense and income categories and the
// base-seed step of the system expense categories (design D1 · D3). `inventory` imports it for
// `Expenses.createAuto` and implements the port `PurchaseLabels` (add-expenses-incomes design D1 · D9).
@Module({
  imports: [PlatformModule, PeopleModule],
  providers: [
    CashClosingPnlRegistry,
    CashOutDatesRegistry,
    ExpenseCategoriesRepository,
    ExpensesRepository,
    Expenses,
    IncomeCategoriesRepository,
    PayrollCoverageRegistry,
    PnlExpenseReads,
    PnlRepository,
    PurchaseLabelsRegistry,
    SalesRevenueRegistry,
    StarterCategories,
    SystemCategorySeed,
  ],
  exports: [
    CashClosingPnlRegistry,
    CashOutDatesRegistry,
    Expenses,
    PayrollCoverageRegistry,
    PnlExpenseReads,
    PurchaseLabelsRegistry,
    SalesRevenueRegistry,
    StarterCategories,
  ],
})
export class FinanceModule implements OnModuleInit {
  constructor(
    private readonly codeTables: CodeTables,
    private readonly runner: TransactionRunner,
    private readonly systemSeed: SystemCategorySeed,
  ) {}

  onModuleInit(): void {
    // Design D3: after the cancel reasons (40) and before the cash-out reasons (60), which point at them.
    this.codeTables.contribute('system expense categories', 50, () =>
      this.runner.run((tx) => this.systemSeed.ensure(tx)),
    );
  }
}
