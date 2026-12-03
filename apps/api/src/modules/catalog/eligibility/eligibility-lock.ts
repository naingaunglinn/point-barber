import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { EligibilityRepository } from '../repositories/eligibility.repository.js';

// The one lock of P2.ELG.02 (CG-DB-08 · add-service-eligibility design D4): the row locks cannot cover a
// pair that has no row yet, so two first ticks of the same cell would both insert an open row. Every
// write of one branch takes this lock, exclusive, after the cheap checks and before the reads its checks
// depend on. It is not part of the money lock order (no day or payroll lock is held with it).
@Injectable()
export class EligibilityLock {
  constructor(private readonly repository: EligibilityRepository) {}

  /** `pg_advisory_xact_lock(hashtextextended('eligibility:' || branch_id, 0))`, held to commit. */
  acquire(tx: Tx, branchId: string): Promise<void> {
    return this.repository.lockBranch(tx, branchId);
  }
}
