import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { BookingsRepository } from '../repositories/bookings.repository.js';

// The token lock of a create (design D5 · P3-RULE-04 #1 · API-IDEM-02 / 03): `bktoken:<sha256 hex>`, a
// transaction-level exclusive advisory lock that **waits** — the second submit of one manage token is served after
// the first and then replays (200). It is not the foundation's `Idempotency.run`, whose try-lock answers 409
// `idempotency_in_progress`. It is the first lock of the create transaction, before any row lock (API-IDEM-06).
@Injectable()
export class BookingTokenLock {
  constructor(private readonly bookings: BookingsRepository) {}

  acquire(tx: Tx, tokenHash: string): Promise<void> {
    return this.bookings.lockToken(tx, tokenHash);
  }
}
