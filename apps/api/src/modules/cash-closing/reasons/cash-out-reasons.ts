import { Injectable } from '@nestjs/common';
import { CashOutReasonStatus, ErrorCode } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { CashOutReasonsRepository } from '../repositories/cash-out-reasons.repository.js';

// `CashOutReasons.find` and `.activeReason` (add-finance-master-lists design D1 · task 4.9; used by
// add-cash-outs-returns P7.CSO.03 step 3 and P7.CSO.05). The cash-out reasons' own routes (P7.COR) add their
// methods to this class when they merge.

export type CashOutReasonRow = NonNullable<Awaited<ReturnType<CashOutReasonsRepository['byId']>>>;

@Injectable()
export class CashOutReasons {
  constructor(private readonly repository: CashOutReasonsRepository) {}

  /** The reason row, an archived one included, or null. */
  find(db: Tx, id: string): Promise<CashOutReasonRow | null> {
    return this.repository.byId(db, id);
  }

  /**
   * The reason row locked `FOR SHARE`: an inactive or archived reason is 422 `reason_inactive`; an unknown id is
   * null (the caller answers 400 `validation` on `reason_id`).
   */
  async activeReason(tx: Tx, id: string): Promise<CashOutReasonRow | null> {
    const row = await this.repository.lockShared(tx, id);
    if (row === null) return null;
    if (row.status !== CashOutReasonStatus.ACTIVE || row.archived_at !== null) {
      throw new ProblemException(ErrorCode.REASON_INACTIVE, 422);
    }
    return row;
  }
}
