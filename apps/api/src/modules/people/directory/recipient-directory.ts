import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { RecipientsRepository } from '../repositories/recipients.repository.js';

// The read-only port for "who holds this code" (add-notifications-inbox design D1 — created by
// add-receivables task 3.6; the other methods of that design come with their change). User ids only.
@Injectable()
export class RecipientDirectory {
  constructor(private readonly repository: RecipientsRepository) {}

  /** The users holding `code` at company scope (GrantSet's definition), read in the caller's transaction. */
  companyScopeHolders(db: Tx, code: string): Promise<string[]> {
    return this.repository.companyScopeHolders(db, code);
  }
}
