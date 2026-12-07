import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The advisory lock of the restore (P8-RULE-10 · CG-DB-08 · add-backup-restore design D4): "one restore
// pending" is a check on rows that a second authorisation cannot see until the first commits, so both the
// authorisation and the cancel take `backup:restore` first, before the settings row and the run row.
// Transaction-level and exclusive; it is not part of the money lock order.

/** The key string of the restore lock. */
export const RESTORE_LOCK_KEY = 'backup:restore';

@Injectable()
export class RestoreLock {
  async acquire(tx: Tx): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${RESTORE_LOCK_KEY}, 0))`;
  }
}
