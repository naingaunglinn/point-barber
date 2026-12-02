import { Injectable } from '@nestjs/common';

import type { Scope } from '../../../common/access/grant-set.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { PurchasesRepository } from '../repositories/purchases.repository.js';

/** What a cost query needs of a handle: raw SQL (the product read passes its own narrowed one). */
type Db = Pick<Tx, '$queryRaw'>;

// The last purchase cost (add-purchases design D9 · P6.PRD.04 · P6.CNT.06 · P6-RULE-01 · F-P6-03 · PU8 ★): the
// `unit_cost_amount` of the latest POSTED purchase line of a product — latest by `purchased_at`, then `posted_at`,
// then the line id — among the lines at the branches the caller's `purchase` view reaches, so a cost never leaks
// past the partial view (reading 2). For display only; no rule reads it.
@Injectable()
export class PurchaseCosts {
  constructor(private readonly repository: PurchasesRepository) {}

  /**
   * `branch_ids` = the caller's `purchase` branches, or `'all'` for a company scope; an empty set gives an empty
   * map without a query. The map holds only products that have a cost; a product with none is absent.
   */
  async lastUnitCosts(
    db: Db,
    input: {
      readonly product_ids: readonly string[];
      readonly branch_ids: readonly string[] | 'all';
    },
  ): Promise<ReadonlyMap<string, bigint>> {
    if (input.product_ids.length === 0 || input.branch_ids.length === 0) return new Map();
    const rows = await this.repository.lastUnitCosts(db, input.product_ids, input.branch_ids);
    return new Map(rows.map((row) => [row.product_id, row.unit_cost_amount]));
  }

  /** The costs for the caller's `purchase` view scope (`AccessContext.viewScope('purchase')`): null without a code. */
  async forScope(
    db: Db,
    productIds: readonly string[],
    scope: Scope | null,
  ): Promise<ReadonlyMap<string, bigint> | null> {
    if (scope === null) return null;
    return this.lastUnitCosts(db, {
      product_ids: productIds,
      branch_ids: scope.all ? 'all' : [...scope.branchIds],
    });
  }
}
