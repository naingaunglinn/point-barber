import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { NotificationsRepository } from '../repositories/notifications.repository.js';

// The lock of one emit with an `occurrence` (CG-DB-08 · add-notifications-inbox design D5): two emits of
// the same type and occurrence take it in turn, so the second sees the first's rows and inserts none.
@Injectable()
export class NotificationOnceLock {
  constructor(private readonly repository: NotificationsRepository) {}

  acquire(tx: Tx, code: string, occurrence: string): Promise<void> {
    return this.repository.lockOccurrence(tx, code, occurrence);
  }
}
