import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { CurrentCompany } from '../../people/index.js';
import { StockAdjustmentReasonsRepository } from '../repositories/stock-adjustment-reasons.repository.js';

// The public reads of the stock adjustment reasons that other modules use (add-product-lines design D1;
// add-product-catalogue #55 adds `find` beside it). `lockActiveShared` is registered with `SettingRefs`
// for the write-off setting (design D10).

@Injectable()
export class AdjustmentReasons {
  constructor(
    private readonly repository: StockAdjustmentReasonsRepository,
    private readonly company: CurrentCompany,
  ) {}

  /**
   * The reason row `FOR SHARE` (held to the end of the caller's transaction): true only when it is a
   * reason of the company and ACTIVE. A disable takes the row `FOR UPDATE`, so it waits for the caller
   * (design D4).
   */
  async lockActiveShared(tx: Tx, id: string): Promise<boolean> {
    return this.repository.lockActiveShared(tx, await this.company.id(tx), id);
  }
}
