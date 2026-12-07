import { Injectable } from '@nestjs/common';

import type { ReadScope } from '../../../common/access/read-scope.js';
import type { Tx } from '../../../common/database/transaction-runner.js';

// The visits of the evidence panel (P5.ATR.07 · D-ATT-06 · add-attendance-records design D1): `scheduling` reads no
// `visits` row itself, and `delivery` (which imports sales, which imports scheduling) cannot be imported from here
// without a cycle, so `delivery` implements this port as `Visits.evidenceOf` and registers it at start-up — the
// `BookedBlocksPort` / `VisitsPort` pattern.

/** One visit of an employee on a date, as the evidence panel lists it. */
export interface EvidenceVisit {
  readonly visit_id: string;
  readonly branch_id: string;
  readonly status: number;
  readonly started_at: Date;
  readonly completed_at: Date | null;
  readonly finished_at: Date | null;
  /** `performer` when `performed_by_employee_id` is the employee, `recorder` when `started_by_user_id` is theirs. */
  readonly role: 'performer' | 'recorder';
}

/** The question of `Visits.evidenceOf(db, { employee_id, user_id, date, branch_ids })`. */
export interface EvidenceVisitsQuery {
  readonly employee_id: string;
  /** The employee's user, null when they have none (then only the performer visits are listed). */
  readonly user_id: string | null;
  /** The Myanmar business date, `YYYY-MM-DD`. */
  readonly date: string;
  /** The branches the caller's grants cover (ADR-012). */
  readonly branch_ids: ReadScope;
}

export interface EvidenceVisitsPort {
  evidenceOf(db: Tx, query: EvidenceVisitsQuery): Promise<EvidenceVisit[]>;
}

/** Where delivery registers its port at start-up. */
@Injectable()
export class EvidenceVisitsRegistry {
  private port: EvidenceVisitsPort | undefined;

  use(port: EvidenceVisitsPort): void {
    this.port = port;
  }

  get visits(): EvidenceVisitsPort {
    if (this.port === undefined) {
      throw new Error('No EvidenceVisitsPort registered (DeliveryModule not loaded)');
    }
    return this.port;
  }
}
