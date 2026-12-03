import { Inject, Injectable } from '@nestjs/common';
import type { CatalogueRow } from '@point/shared';
import type { Logger } from 'pino';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { InvalidEmit } from './notification-errors.js';
import { RecipientDirectory } from './recipient-directory.js';

// Who an emit goes to, by the four rules of P8-RULE-02 (add-notifications-inbox design D4). The result
// is the raw list; the sign-in and actor filters are the emit's.

export interface RuleInput {
  readonly branch_id: string | null;
  readonly recipients: readonly string[] | undefined;
  readonly on_date: string;
}

@Injectable()
export class RecipientRules {
  constructor(
    private readonly directory: RecipientDirectory,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  async resolve(tx: Tx, row: CatalogueRow, input: RuleInput): Promise<string[]> {
    const { recipients } = input;
    switch (row.recipient_rule) {
      case 1:
        return recipients !== undefined ? [...recipients] : this.admins(tx, row.related_code);
      case 2:
        if (recipients !== undefined) return [...recipients];
        return this.managers(tx, row, input);
      case 3:
        if (recipients === undefined || recipients.length === 0) {
          this.log.warn({ code: row.code }, 'notification of rule 3 emitted with no recipients');
          return [];
        }
        return [...recipients];
      default:
        if (recipients !== undefined) return [...recipients];
        return this.directory.get().staffAssignedTo(tx, this.branchOf(row, input), input.on_date);
    }
  }

  /** Rule 1: company-scope holders of the related code, else the company admins (P1-RULE-12). */
  async admins(tx: Tx, relatedCode: string | null | undefined): Promise<string[]> {
    const reads = this.directory.get();
    const holders = relatedCode ? await reads.companyScopeHolders(tx, relatedCode) : [];
    return holders.length > 0 ? holders : reads.companyAdmins(tx);
  }

  /** Rule 2: branch-scope holders of the branch, and company-scope holders assigned to it that day. */
  async managers(
    tx: Tx,
    row: Pick<CatalogueRow, 'code' | 'related_code'>,
    input: Pick<RuleInput, 'branch_id' | 'on_date'>,
  ): Promise<string[]> {
    const reads = this.directory.get();
    const code = row.related_code ?? '';
    const branchId = this.branchOf(row, input);
    const [branchHolders, companyHolders] = await Promise.all([
      reads.branchScopeHolders(tx, code, branchId),
      reads.companyScopeHolders(tx, code),
    ]);
    const assigned = await reads.assignedTo(tx, companyHolders, branchId, input.on_date);
    return [...new Set([...branchHolders, ...assigned])];
  }

  private branchOf(row: Pick<CatalogueRow, 'code'>, input: Pick<RuleInput, 'branch_id'>): string {
    if (input.branch_id === null) throw new InvalidEmit(row.code, 'branch_id', 'is required');
    return input.branch_id;
  }
}
