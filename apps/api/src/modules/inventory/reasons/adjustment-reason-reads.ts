import { Injectable } from '@nestjs/common';
import type { AdjustmentReason, AdjustmentReasonListQuery } from '@point/shared';

import { CurrentCompany } from '../../people/index.js';
import { StockAdjustmentReasonsRepository } from '../repositories/stock-adjustment-reasons.repository.js';
import { toAdjustmentReason } from './adjustment-reason-mapper.js';

/** What a read needs of a database handle: the caller's transaction or the read client. */
type Db = Parameters<StockAdjustmentReasonsRepository['list']>[0];

// P6.RSN.01 — the operational list of the adjustment dialogs and the management list of *Settings › Stock
// adjustment reasons* (add-product-catalogue design D5). The access check of `status=0` is the controller's
// (design D2); this reads what it is asked.
@Injectable()
export class AdjustmentReasonReads {
  constructor(
    private readonly repository: StockAdjustmentReasonsRepository,
    private readonly company: CurrentCompany,
  ) {}

  /** Reasons by `sort_order`, `name_mm`, `id` with the statuses asked for (default ACTIVE). */
  async list(db: Db, query: AdjustmentReasonListQuery): Promise<AdjustmentReason[]> {
    const rows = await this.repository.list(db, await this.company.id(), query.status);
    return rows.map(toAdjustmentReason);
  }
}
