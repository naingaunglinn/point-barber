import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The customer members of report ⑨ (add-reports-operations task 3.3 · design D5 · P8-RULE-14 KPI definitions · OP6 ★):
// they count FINISHED visits, which `sales` owns. `booking` declares the port and `sales` implements and registers it
// at start-up — the pattern of `CustomerActivity` — so `booking` never imports `sales` (the module map wins over the
// wording of D5; lead 03/Dec/2026).

/** The visits of a period at the branches read, counted by the sale's business date. */
export interface VisitCustomerCounts {
  /** Distinct identified customers with a FINISHED visit in the period. */
  readonly served: number;
  /** Of those, customers with a FINISHED visit finished earlier than one of theirs in the period, at any branch. */
  readonly returning: number;
  /** FINISHED service visits (a sale with a visit) whose sale has no customer. */
  readonly unidentified: number;
}

export interface VisitCustomersPort {
  counts(
    db: Tx,
    input: { readonly branchIds: readonly string[]; readonly from: string; readonly to: string },
  ): Promise<VisitCustomerCounts>;
}

/** Filled once by the sales module at start-up. */
@Injectable()
export class VisitCustomersRegistry {
  private current: VisitCustomersPort | undefined;

  use(port: VisitCustomersPort): void {
    this.current = port;
  }

  get port(): VisitCustomersPort {
    if (this.current === undefined) {
      throw new Error(
        'VisitCustomersRegistry: no implementation registered (sales has not started)',
      );
    }
    return this.current;
  }
}
