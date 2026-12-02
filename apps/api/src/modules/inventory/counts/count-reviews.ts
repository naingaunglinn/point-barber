import { Injectable } from '@nestjs/common';
import type { CountReview, CountReviewFilter } from '@point/shared';

import { PrismaService } from '../../../common/database/prisma.service.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { StockCountsRepository } from '../repositories/stock-counts.repository.js';
import { notFound } from './count-checks.js';
import { toProductRef, toReasonRef } from './count-dto.js';
import { differenceOf, matchesFilter, summarise } from './count-math.js';

// P6.CNT.06 — the review (add-stock-counts design D7 · owner D8 · F-P6-03 · CN1 ★). Read only, any status: the
// reviewer, a `stock.count` holder, sees the expected quantity before the post. The summary covers every line,
// whatever the filter. The cost members are null until add-purchases (#58) fills them behind `purchase.view⁺`.

@Injectable()
export class CountReviews {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: StockCountsRepository,
  ) {}

  async review(id: string, filter: CountReviewFilter): Promise<CountReview> {
    const row = isUuid(id) ? await this.repository.find(this.prisma, id) : null;
    if (row === null) throw notFound();
    const lines = await this.repository.linesOf(this.prisma, id);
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
          last_unit_cost_amount: null,
        })),
      summary: summarise(lines),
    };
  }
}
