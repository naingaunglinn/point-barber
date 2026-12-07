import { Injectable } from '@nestjs/common';
import { type CountReview, type CountReviewFilter, type Mmk, moneyToWire } from '@point/shared';

import { type Scope, reaches } from '../../../common/access/grant-set.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { PurchaseCosts } from '../purchases/purchase-costs.js';
import { StockCountsRepository } from '../repositories/stock-counts.repository.js';
import { notFound } from './count-checks.js';
import { toProductRef, toReasonRef } from './count-dto.js';
import { approxCostOf, differenceOf, matchesFilter, summarise } from './count-math.js';

// P6.CNT.06 — the review (add-stock-counts design D7 · owner D8 · F-P6-03 · CN1 ★). Read only, any status: the
// reviewer, a `stock.count` holder, sees the expected quantity before the post. The summary covers every line,
// whatever the filter. The cost members come from `PurchaseCosts` (add-purchases design D9 · owner CN-R1 = A): only for a caller whose
// `purchase` view scope covers the count's branch; any other caller gets null in every one.

const moneyOrNull = (amount: bigint | null | undefined): number | null =>
  amount === null || amount === undefined ? null : moneyToWire(amount as Mmk);

@Injectable()
export class CountReviews {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: StockCountsRepository,
    private readonly costs: PurchaseCosts,
  ) {}

  async review(
    id: string,
    filter: CountReviewFilter,
    purchaseScope: Scope | null,
  ): Promise<CountReview> {
    const row = isUuid(id) ? await this.repository.find(this.prisma, id) : null;
    if (row === null) throw notFound();
    const lines = await this.repository.linesOf(this.prisma, id);
    // The cost only for a caller who also holds a purchase view code for the count's branch (P6-RULE-10 · F-P6-03).
    const costs =
      purchaseScope !== null && reaches(purchaseScope, row.branch_id)
        ? await this.costs.forScope(
            this.prisma,
            lines.map((line) => line.product_id),
            purchaseScope,
          )
        : null;
    const approx = approxCostOf(lines, costs);
    return {
      count_id: row.id,
      status: row.status as CountReview['status'],
      items: lines
        .filter((line) => matchesFilter(line, filter))
        .map((line) => ({
          item_id: line.id,
          product: toProductRef(line.products),
          expected_quantity: line.expected_quantity,
          counted_quantity: line.counted_quantity,
          difference_quantity: differenceOf(line),
          adjustment_reason: toReasonRef(line.stock_adjustment_reasons),
          note: line.note,
          last_unit_cost_amount: moneyOrNull(costs?.get(line.product_id)),
        })),
      summary: {
        ...summarise(lines),
        approx_cost_amount: moneyOrNull(approx),
      },
    };
  }
}
