import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The advisory lock of the idempotency helper (API-IDEM-06 · CG-DB-08): the statement lives in a
// repository, as the guard check-advisory-locks requires. The helper `Idempotency.run` calls it.
@Injectable()
export class IdempotencyRepository {
  /**
   * Tries the transaction-level lock `idem:<key>`, held until the transaction ends. True when this
   * request took it; false when a running request holds it (a try-lock never waits).
   */
  async tryLock(tx: Tx, key: string): Promise<boolean> {
    const [lock] = await tx.$queryRaw<{ taken: boolean }[]>`
      SELECT pg_try_advisory_xact_lock(hashtextextended(${`idem:${key}`}, 0)) AS taken`;
    return lock?.taken === true;
  }
}
