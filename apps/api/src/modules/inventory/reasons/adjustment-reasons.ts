import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { CurrentCompany } from '../../people/index.js';
import { StockAdjustmentReasonsRepository } from '../repositories/stock-adjustment-reasons.repository.js';

// The public reads of the stock adjustment reasons that other modules use (add-product-lines design D1;
// `find` is add-product-catalogue's (design D1)). `lockActiveShared` is registered with `SettingRefs`
// for the write-off setting (design D10).

/** What a read needs of a database handle: the caller's transaction or the read client. */
type Db = Parameters<StockAdjustmentReasonsRepository['find']>[0];

/** A reason as the stock changes that name one need it (add-product-catalogue design D1). */
export interface AdjustmentReasonRef {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  /** 0 INACTIVE · 1 ACTIVE (`AdjustmentReasonStatus`). */
  readonly status: number;
}

@Injectable()
export class AdjustmentReasons {
  constructor(
    private readonly repository: StockAdjustmentReasonsRepository,
    private readonly company: CurrentCompany,
  ) {}

  /** The company's reason with this id, disabled ones included; null when it is no reason of the company. */
  async find(db: Db, id: string): Promise<AdjustmentReasonRef | null> {
    const row = isUuid(id)
      ? await this.repository.find(db, await this.company.id(), id)
      : null;
    return row === null
      ? null
      : { id: row.id, name_mm: row.name_mm, name_en: row.name_en, status: row.status };
  }

  /**
   * The reason row `FOR SHARE` (held to the end of the caller's transaction): true only when it is a
   * reason of the company and ACTIVE. A disable takes the row `FOR UPDATE`, so it waits for the caller
   * (design D4).
   */
  async lockActiveShared(tx: Tx, id: string): Promise<boolean> {
    return this.repository.lockActiveShared(tx, await this.company.id(tx), id);
  }
}
