import { Module } from '@nestjs/common';

import { PeopleModule } from '../people/index.js';
import { PlatformModule } from '../platform/index.js';
import { Expenses } from './expenses/expenses.js';
import { PurchaseLabelsRegistry } from './ports/purchase-labels-port.js';
import { ExpensesRepository } from './repositories/expenses.repository.js';

// Bounded context `finance` (ADR-001 · docs/engineering/module-map.md): Part 7 expenses, manual incomes and the P&L.
// `inventory` imports it for `Expenses.createAuto` and implements the port `PurchaseLabels` (add-expenses-incomes
// design D1 · D9); the module grows with that change and add-finance-master-lists.
@Module({
  imports: [PlatformModule, PeopleModule],
  providers: [ExpensesRepository, PurchaseLabelsRegistry, Expenses],
  exports: [Expenses, PurchaseLabelsRegistry],
})
export class FinanceModule {}
