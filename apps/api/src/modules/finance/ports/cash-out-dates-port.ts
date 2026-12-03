import { Injectable } from '@nestjs/common';
import type { BusinessDate, Mmk } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The port `CashOutDates` (add-cash-outs-returns design D1 · ADR-001 rule 1 · CG-ARCH-04 · Part 7 §14
// `Expense.links`): what `finance` readers ask of `cash-closing` — the business date and amount of cash outs —
// without importing it. It is declared here and implemented by `cash-closing`, which registers its wrapper in
// `CashClosingModule.onModuleInit`, as `PurchaseLabelsRegistry` is for `inventory`.

export interface CashOutOrigin {
  readonly business_date: BusinessDate;
  readonly amount: Mmk;
}

export interface CashOutDates {
  /** One batched read; an id that matches no row is absent from the map (a cancelled cash out is answered). */
  origins(db: Tx, cashOutIds: readonly string[]): Promise<ReadonlyMap<string, CashOutOrigin>>;
}

/** Where `cash-closing` registers its implementation at start-up. */
@Injectable()
export class CashOutDatesRegistry {
  private port: CashOutDates | undefined;

  use(port: CashOutDates): void {
    this.port = port;
  }

  get dates(): CashOutDates {
    if (this.port === undefined) {
      throw new Error('No CashOutDates registered (CashClosingModule not loaded)');
    }
    return this.port;
  }
}
