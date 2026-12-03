import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The port from `scheduling` to the visits (add-availability-lookup design D1 · "Shared pieces" — ADR-001
// rule 1): `delivery` imports `booking`, `sales` and `catalog`, so `scheduling` reads the in-progress visits
// of barbers through a port it declares. `delivery`'s `VisitBusy` implements it and registers at start-up.

/** A visit of an employee that keeps them busy: STARTED, not completed, not a late entry (P2-RULE-10 step 3). */
export interface InProgressVisit {
  readonly employee_id: string;
  readonly started_at: Date;
  /**
   * Σ (duration + buffer) of the visit's planned items; null when a walk-in has no active service line
   * (the rule then takes `now` + the slot interval).
   */
  readonly planned_minutes: number | null;
}

export interface VisitBusyPort {
  /** The visits of `employee_ids` at any branch with status 1 STARTED, `completed_at` null, no late entry, started by `now`. */
  inProgress(
    db: Tx,
    query: { readonly employee_ids: readonly string[]; readonly now: Date },
  ): Promise<InProgressVisit[]>;
}

/** Where `delivery` registers its `VisitBusyPort` at start-up. */
@Injectable()
export class VisitBusyRegistry {
  private port: VisitBusyPort | undefined;

  use(port: VisitBusyPort): void {
    this.port = port;
  }

  get visits(): VisitBusyPort {
    if (this.port === undefined) {
      throw new Error('No VisitBusyPort registered (DeliveryModule not loaded)');
    }
    return this.port;
  }
}
