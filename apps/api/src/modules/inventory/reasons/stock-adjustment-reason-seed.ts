import { Inject, Injectable } from '@nestjs/common';
import { REFUND_DAMAGED_REASON_ID, REFUND_DAMAGED_REASON_NAMES } from '@point/shared';
import type { Logger } from 'pino';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { CurrentCompany } from '../../people/index.js';
import { StockAdjustmentReasonsRepository } from '../repositories/stock-adjustment-reasons.repository.js';

// The base-seed step `stock adjustment reasons` (order 35 — after the payment methods 30, before the
// notification types 40), every environment: the refund write-off reason "ပျက်စီး — customer ပြန်ပေး" with
// the fixed id REFUND_DAMAGED_REASON_ID (P6-RULE-07 · P6-RULE-16 · Part 6 §13 · add-product-lines design
// D3 · PL3 ★). The row is written once: a rename or a status the admin set is kept, and the seed writes
// nothing else — no audit row, no setting row.

/** The error line when another reason already holds the name (design D3; never the text — CG-OBS-03). */
export const WRITE_OFF_SEED_SKIPPED = 'stock.write_off_reason_seed_skipped';

@Injectable()
export class StockAdjustmentReasonSeed {
  constructor(
    private readonly repository: StockAdjustmentReasonsRepository,
    private readonly company: CurrentCompany,
    private readonly clock: Clock,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  async ensure(tx: Tx): Promise<void> {
    const companyId = await this.company.id(tx);
    const inserted = await this.repository.insertWriteOff(
      tx,
      { id: REFUND_DAMAGED_REASON_ID, company_id: companyId, ...REFUND_DAMAGED_REASON_NAMES },
      this.clock.now(),
    );
    if (inserted) return;
    if ((await this.repository.findId(tx, companyId, REFUND_DAMAGED_REASON_ID)) !== null) return;
    // Another reason of the company holds the name (typed by an admin before this change started): write
    // nothing, say so once, and let the start go on — the admin points the setting at that reason.
    const holder = await this.repository.findIdByName(
      tx,
      companyId,
      REFUND_DAMAGED_REASON_NAMES.name_mm,
    );
    this.log.error({ reason_id: holder }, WRITE_OFF_SEED_SKIPPED);
  }
}
