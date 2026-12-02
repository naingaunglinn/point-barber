import { Inject, Injectable } from '@nestjs/common';
import type { Logger } from 'pino';

import { PrismaService } from '../../../common/database/prisma.service.js';
import { LOGGER } from '../../../common/logging/logger.js';
import {
  LevelReconcileRepository,
  type ReconcileResult,
} from '../repositories/level-reconcile.repository.js';

/** The queue of the nightly check (ADR-002 · add-stock-levels-usage design D11); created by `db/scripts/migrate.mjs`. */
export const STOCK_RECONCILE_LEVELS = 'stock.reconcile_levels';
/** 01:30 every day, Myanmar time (the `Jobs` default zone). */
export const STOCK_RECONCILE_LEVELS_CRON = '30 1 * * *';

// P6-RULE-14: compares every cached quantity with the sum of its movements in one read-only statement and
// changes nothing. The result `{ checked, mismatches }` is returned and logged; the notification of a
// mismatch (task 5.5) and the stored job output wait for #18 and the system-jobs endpoint.
@Injectable()
export class ReconcileLevelsJob {
  constructor(
    private readonly levels: LevelReconcileRepository,
    private readonly read: PrismaService,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  async run(): Promise<ReconcileResult> {
    const result = await this.levels.compareAll(this.read);
    this.log.info(
      { checked: result.checked, mismatches: result.mismatches.length },
      'stock levels compared with the ledger',
    );
    return result;
  }
}
