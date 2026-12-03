import { Injectable } from '@nestjs/common';
import type { BusinessDate } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { CurrentCompany } from '../../people/index.js';
import { CashOutDatesRegistry } from '../ports/cash-out-dates-port.js';
import { PnlRepository } from '../repositories/pnl.repository.js';
import type { CashOutOrigins, ExpenseGroup, PnlScope, ReversalRow } from './pnl-types.js';

// The expense side of one P&L month (add-pnl design D3 · task 3.4): the grouped statement, the bounded reversal-row
// read, and the origin of each reversal — the date and amount of the cash out that was taken — from the port
// `CashOutDates`, in one batched call (`finance` does not read `cash_outs`). Three statements for any number of
// categories and rows. `Pnl.compute` (add-pnl A4) calls it inside its snapshot.

export interface ExpenseReads {
  readonly groups: ExpenseGroup[];
  readonly reversals: ReversalRow[];
  readonly origins: CashOutOrigins;
}

@Injectable()
export class PnlExpenseReads {
  constructor(
    private readonly repository: PnlRepository,
    private readonly company: CurrentCompany,
    private readonly dates: CashOutDatesRegistry,
  ) {}

  async read(
    db: Tx,
    input: { scope: PnlScope; from: BusinessDate; to: BusinessDate },
  ): Promise<ExpenseReads> {
    const range = { company_id: await this.company.id(db), from: input.from, to: input.to };
    const groups = await this.repository.expensesByCategory(db, input.scope, range);
    const reversals = await this.repository.reversalRows(db, input.scope, range);
    const cashOutIds = [
      ...new Set(reversals.flatMap((row) => (row.cash_out_id === null ? [] : [row.cash_out_id]))),
    ];
    const origins =
      cashOutIds.length === 0 ? new Map() : await this.dates.dates.origins(db, cashOutIds);
    return { groups, reversals, origins };
  }
}
