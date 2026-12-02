import { Inject, Injectable } from '@nestjs/common';
import { EmployeeReceivableStatus, type Mmk, sumMoney } from '@point/shared';
import type { Logger } from 'pino';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { receivableBalance } from './receivable-balance.js';
import { ReceivablesRepository, type ReceivableSums } from './receivables.repository.js';

// The one read of the balance of receivables (design D1 interface table · D3): rows 53 / 54 and the three
// surfaces of this change (list, pay answer, self read) all go through it, so one receivable has one
// balance everywhere. A read: no lock.

export interface ReceivableBalance extends ReceivableSums {
  readonly principal_amount: Mmk;
  readonly balance_amount: Mmk;
  readonly status: number;
}

@Injectable()
export class ReceivableReads {
  constructor(
    private readonly repository: ReceivablesRepository,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  /** Per id of `ids` (an unknown id is absent): the principal, both sums, the balance and the status. */
  async balances(db: Tx, ids: readonly string[]): Promise<Map<string, ReceivableBalance>> {
    const rows = await db.employee_receivables.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, principal_amount: true, status: true },
      take: ids.length,
    });
    const sums = await this.repository.sums(
      db,
      rows.map((row) => row.id),
    );
    const result = new Map<string, ReceivableBalance>();
    for (const row of rows) {
      const sum = sums.get(row.id);
      if (sum === undefined) continue;
      result.set(row.id, this.balanceOf(row.id, row.principal_amount as Mmk, row.status, sum));
    }
    return result;
  }

  /** The balance of one receivable from its row and sums; logs one warning when it is overdrawn. */
  balanceOf(id: string, principal: Mmk, status: number, sums: ReceivableSums): ReceivableBalance {
    if (
      status !== EmployeeReceivableStatus.CANCELLED &&
      sumMoney([sums.repaid_amount, sums.pending_deduction_amount]) > principal
    ) {
      // Repaid + pending above the principal is reachable (design D3): one warning, no amount.
      this.log.warn({ receivable_id: id }, 'receivable deductions exceed the principal');
    }
    return {
      principal_amount: principal,
      ...sums,
      balance_amount: receivableBalance({ principal_amount: principal, ...sums, status }),
      status,
    };
  }
}
