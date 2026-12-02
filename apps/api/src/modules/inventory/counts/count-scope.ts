import { Injectable } from '@nestjs/common';
import { ProductStatus } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { type ScopeRow, StockCountsRepository } from '../repositories/stock-counts.repository.js';

// The product set of a count (add-stock-counts design D5 · P6-RULE-10 · owner D8 · CN3 ★): the company's
// non-archived products that are ACTIVE (with or without a level row — the first count of a branch is its
// opening balance, P6-RULE-16) plus the INACTIVE ones whose quantity at the branch is not 0, inside the chosen
// categories when there are any. One statement reads every non-archived product with its quantity; the
// filter is `isCounted`, a pure rule.

export type ScopeLine = ScopeRow;

/** P6-RULE-10: an ACTIVE product is counted whatever its quantity; an INACTIVE one only while it holds stock. */
export function isCounted(line: Pick<ScopeLine, 'status' | 'expected_quantity'>): boolean {
  return line.status === ProductStatus.ACTIVE || line.expected_quantity !== 0;
}

@Injectable()
export class CountScope {
  constructor(private readonly repository: StockCountsRepository) {}

  /** The lines of a count started now, in the order of the entry screen; `expected_quantity` = the branch level. */
  async linesFor(
    db: Pick<Tx, '$queryRaw'>,
    scope: {
      readonly company_id: string;
      readonly branch_id: string;
      readonly category_ids: readonly string[];
    },
  ): Promise<ScopeLine[]> {
    const rows = await this.repository.scopeRows(db, {
      companyId: scope.company_id,
      branchId: scope.branch_id,
      categoryIds: scope.category_ids,
    });
    return rows.filter(isCounted);
  }
}
