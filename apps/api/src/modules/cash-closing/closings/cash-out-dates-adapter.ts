import { Injectable } from '@nestjs/common';
import { type Mmk, businessDateOf } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { CashOutDates, CashOutOrigin } from '../../finance/index.js';
import { CashOutsRepository } from '../repositories/cash-outs.repository.js';

// The port `CashOutDates` of `finance` (add-cash-outs-returns design D1 · ADR-001 rule 1 · CG-ARCH-04): a thin
// wrapper over one batched read of `cash_outs`, registered in `CashClosingModule.onModuleInit`.

@Injectable()
export class CashOutDatesAdapter implements CashOutDates {
  constructor(private readonly repository: CashOutsRepository) {}

  async origins(
    db: Tx,
    cashOutIds: readonly string[],
  ): Promise<ReadonlyMap<string, CashOutOrigin>> {
    if (cashOutIds.length === 0) return new Map();
    const rows = await this.repository.origins(db, cashOutIds);
    return new Map(
      rows.map((row) => [
        row.id,
        { business_date: businessDateOf(row.business_date), amount: row.amount as Mmk },
      ]),
    );
  }
}
