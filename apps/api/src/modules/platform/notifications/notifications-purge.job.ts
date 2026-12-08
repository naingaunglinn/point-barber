import { Inject, Injectable } from '@nestjs/common';
import { NOTIFICATION_RETENTION_DAYS, PURGE_BATCH_SIZE } from '@point/shared';
import type { Logger } from 'pino';

import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { NotificationsRepository } from '../repositories/notifications.repository.js';

export const NOTIFICATIONS_PURGE = 'notifications.purge';
/** Nightly at 02:00 Asia/Yangon (ADR-002 · D-NTF-02); the schedule's time zone is the job service's. */
export const NOTIFICATIONS_PURGE_CRON = '0 2 * * *';

const DAY_MS = 86_400_000;

// The nightly `notifications.purge` (add-notifications-inbox design D7 · D-NTF-02 · P8-RULE-18 · ADR-002): every
// notification created before `now − 90 days` is deleted, whatever its read or deleted state, in batches of 5,000
// (one short transaction each). The cutoff is strict (`created_at < cutoff`). A second run finds nothing more.
// Myanmar Time has no daylight saving, so 90 days are 90 × 24 hours.
@Injectable()
export class NotificationsPurge {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly rows: NotificationsRepository,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  /** The size of each batch that was deleted, in order. */
  async run(now: Date): Promise<number[]> {
    const cutoff = new Date(now.getTime() - NOTIFICATION_RETENTION_DAYS * DAY_MS);
    const batches: number[] = [];
    for (;;) {
      const deleted = await this.runner.run((tx) =>
        this.rows.purgeBatch(tx, cutoff, PURGE_BATCH_SIZE),
      );
      if (deleted === 0) break;
      batches.push(deleted);
      if (deleted < PURGE_BATCH_SIZE) break;
    }
    this.log.info(
      { job: NOTIFICATIONS_PURGE, batches, deleted: batches.reduce((sum, n) => sum + n, 0) },
      'notifications.purge done',
    );
    return batches;
  }
}
