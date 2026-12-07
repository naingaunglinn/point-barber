import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { CommissionableRequest, CommissionableSales } from '../../commission/index.js';
import { CommissionableSalesRepository } from '../repositories/commissionable-sales.repository.js';

// `CommissionableSales` of `commission` (add-commission-plans design D1 · D6): registered in
// `SalesModule.onModuleInit`. One grouped read answers every request, so the statement count does not grow
// with the number of employees (CG-PERF-02). Money stays a whole-MMK `bigint`; a sum beyond the JSON
// safe-integer range is refused here, because the wire carries it as a JSON integer (API-DATA-02).
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

@Injectable()
export class SalesCommissionableSales implements CommissionableSales {
  constructor(private readonly repository: CommissionableSalesRepository) {}

  async base(
    tx: Tx,
    requests: readonly CommissionableRequest[],
  ): Promise<ReadonlyMap<string, bigint>> {
    const keys = new Set(requests.map((request) => request.key));
    if (keys.size !== requests.length)
      throw new Error('CommissionableSales: duplicate request key');
    const result = new Map<string, bigint>();
    for (const row of await this.repository.bases(tx, requests)) {
      if (row.base < 0n || row.base > MAX_SAFE) {
        throw new RangeError(`Commissionable base out of range for request ${row.key}`);
      }
      result.set(row.key, row.base);
    }
    return result;
  }
}
