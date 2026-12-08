import { Inject, Injectable } from '@nestjs/common';
import { businessDateOf } from '@point/shared';
import type { Logger } from 'pino';

import { Clock } from '../../../common/clock/clock.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { Notifications } from '../../platform/index.js';
import {
  LevelReconcileRepository,
  type ReconcileResult,
} from '../repositories/level-reconcile.repository.js';

/** The queue of the nightly check (ADR-002 · add-stock-levels-usage design D11); created by `db/scripts/migrate.mjs`. */
export const STOCK_RECONCILE_LEVELS = 'stock.reconcile_levels';
/** 01:30 every day, Myanmar time (the `Jobs` default zone). */
export const STOCK_RECONCILE_LEVELS_CRON = '30 1 * * *';

// P6-RULE-14: compares every cached quantity with the sum of its movements in one read-only statement and
// changes nothing. The result `{ checked, mismatches }` is returned and logged (the stored job output waits for
// the system-jobs endpoint); at least one differing pair notifies the company admins once with
// `stock.level_mismatch` — `occurrence` is the run date, so a retry of the same night adds none (design D11 · D12).
@Injectable()
export class ReconcileLevelsJob {
  constructor(
    private readonly levels: LevelReconcileRepository,
    private readonly read: PrismaService,
    private readonly notifications: Notifications,
    private readonly clock: Clock,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  async run(): Promise<ReconcileResult> {
    const result = await this.levels.compareAll(this.read);
    this.log.info(
      { checked: result.checked, mismatches: result.mismatches.length },
      'stock levels compared with the ledger',
    );
    if (result.mismatches.length > 0) {
      await this.notifications.emit('stock.level_mismatch', {
        payload: { count: result.mismatches.length, checked: result.checked },
        occurrence: `mismatch:${businessDateOf(this.clock.now())}`,
      });
    }
    return result;
  }
}
