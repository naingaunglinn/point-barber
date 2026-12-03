import { Injectable } from '@nestjs/common';
import type { BusinessDate } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { DailyClosingsRepository } from '../repositories/daily-closings.repository.js';

// `DailyClosings.openDays(db, branch_ids, from, to)` — the month-end gate (add-cash-outs-returns design D10 ·
// P7-RULE-03 · P7-RULE-12). The body is provisional: a pair for every branch-day of the range that has a cash out
// or a cash return that is not cancelled and no CLOSED closing row. `add-daily-closing` (row 44) replaces it with
// the full definition; the signature stays. No range bound here, one statement for the whole range.

export interface OpenDay {
  readonly branch_id: string;
  readonly business_date: BusinessDate;
}

@Injectable()
export class DailyClosings {
  constructor(private readonly repository: DailyClosingsRepository) {}

  async openDays(
    db: Tx,
    branchIds: readonly string[],
    from: BusinessDate,
    to: BusinessDate,
  ): Promise<readonly OpenDay[]> {
    if (branchIds.length === 0 || from > to) return [];
    return this.repository.openDays(db, branchIds, from, to);
  }
}
