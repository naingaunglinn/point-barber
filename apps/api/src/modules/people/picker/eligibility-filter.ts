import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The port `EligibilityFilter` (add-service-prices design D1 · ADR-001 rule 1): the employee picker P1.EMP.09
// lives in `people`, but the eligibility rows are `catalog`'s. `people` declares what it needs and `catalog`
// implements it at start-up (`use`), as the foundation's `GrantSource` does — no import cycle. The picker asks
// only when a request lists a service; without an implementation the call fails loudly instead of answering
// too wide.

export interface EligibilityFilterKey {
  readonly branch_id: string;
  /** Every listed service must hold. */
  readonly service_ids: readonly string[];
  /** `true` = `home_allowed` is required on each listed service. */
  readonly home: boolean;
  /** Myanmar calendar date; both ends of an eligibility row inclusive. */
  readonly date: string;
  readonly employee_ids: readonly string[];
}

export type EligibilityKeep = (db: Tx, key: EligibilityFilterKey) => Promise<string[]>;

@Injectable()
export class EligibilityFilter {
  private implementation: EligibilityKeep | null = null;

  /** Called once by the implementing module (`catalog`) at start-up. */
  use(keep: EligibilityKeep): void {
    if (this.implementation !== null) throw new Error('EligibilityFilter: registered twice');
    this.implementation = keep;
  }

  /** The ids among `employee_ids` that are eligible for every listed service at the branch on the date. */
  keep(db: Tx, key: EligibilityFilterKey): Promise<string[]> {
    if (this.implementation === null) {
      throw new Error('EligibilityFilter: no implementation (the catalog module is not loaded)');
    }
    return this.implementation(db, key);
  }
}
