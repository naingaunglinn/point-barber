import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';

// What the emit needs from the people module (add-notifications-inbox design D1 · D4): user ids only.
// `platform` does not import `people` — people builds on platform — so people registers its queries
// here at start-up, as it does for the settings store (docs/engineering/module-map.md).

export interface RecipientReads {
  companyScopeHolders(tx: Tx, code: string): Promise<string[]>;
  branchScopeHolders(tx: Tx, code: string, branchId: string): Promise<string[]>;
  companyAdmins(tx: Tx): Promise<string[]>;
  staffAssignedTo(tx: Tx, branchId: string, onDate: string): Promise<string[]>;
  assignedTo(
    tx: Tx,
    userIds: readonly string[],
    branchId: string,
    onDate: string,
  ): Promise<string[]>;
  signInEligible(tx: Tx, userIds: readonly string[]): Promise<string[]>;
}

@Injectable()
export class RecipientDirectory {
  private reads: RecipientReads | undefined;

  use(reads: RecipientReads): void {
    this.reads = reads;
  }

  get(): RecipientReads {
    if (this.reads === undefined) {
      throw new Error('RecipientDirectory: nothing registered (PeopleModule not loaded)');
    }
    return this.reads;
  }
}
