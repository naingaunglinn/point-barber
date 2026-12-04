import { Injectable } from '@nestjs/common';
import type { Mmk } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The port `ReceivableLedger` (add-cash-outs-returns design D1 · P5-RULE-11 · ADR-001 rule 1): what a type 2 cash
// out asks of the receivable ledger of `payroll`. It is declared here because `payroll` already imports
// `cash-closing` (`DailyClosings.openDays` at payroll finalize — P7-RULE-03); row 52 registers its implementation in
// `PayrollModule.onModuleInit`, as `inventory` registers `PurchaseLabels`. It takes no day lock of its own and keeps
// any lock it takes compatible with "day lock, then cash-out row" (design D4).

export interface IssueForCashOutInput {
  readonly cash_out_id: string;
  readonly employee_id: string;
  /** `ReceivableKind` of the reason. */
  readonly kind: number;
  readonly principal_amount: Mmk;
  readonly installment_amount?: Mmk;
  readonly repayment_start_date?: string;
  /** The note of the cash out; left out when it is empty. */
  readonly reason?: string;
  readonly issued_at: Date;
  readonly actor_user_id: string;
}

export abstract class ReceivableLedger {
  abstract issueForCashOut(tx: Tx, input: IssueForCashOutInput): Promise<{ receivable_id: string }>;
  abstract updateReasonForCashOut(
    tx: Tx,
    cashOutId: string,
    change: { readonly reason: string },
    actorUserId: string,
  ): Promise<void>;
  abstract cancelForCashOut(
    tx: Tx,
    cashOutId: string,
    actorUserId: string,
    reason: string,
  ): Promise<void>;
  abstract idsForCashOuts(
    db: Tx,
    cashOutIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>>;
}

/** Where `payroll` (row 52) registers the ledger at start-up; a call with none registered is a clear internal error. */
@Injectable()
export class ReceivableLedgerRegistry {
  private port: ReceivableLedger | undefined;

  use(port: ReceivableLedger): void {
    this.port = port;
  }

  get ledger(): ReceivableLedger {
    if (this.port === undefined) {
      throw new Error(
        'No ReceivableLedger registered (the receivable ledger of payroll is missing)',
      );
    }
    return this.port;
  }
}
