import { Injectable } from '@nestjs/common';
import { PERMISSIONS } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { PeopleDirectory } from '../../people/index.js';
import { RecipientDirectory } from '../../platform/index.js';

// The users a `receivable.changed` reaches (design D9): the employee's own user and the users who hold
// a `payroll.*` code at company scope — the union over the codes of the catalogue, de-duplicated. The
// employee's room comes first; an employee without a user has none.

const PAYROLL_CODES = PERMISSIONS.filter((entry) => entry.module === 'payroll').map(
  (entry) => entry.code,
);

@Injectable()
export class ReceivableRecipients {
  constructor(
    private readonly directory: PeopleDirectory,
    private readonly holders: RecipientDirectory,
  ) {}

  async userIds(tx: Tx, employeeId: string): Promise<string[]> {
    const own = await this.directory.userIdOfEmployee(tx, employeeId);
    const ids = new Set<string>(own === null ? [] : [own]);
    for (const code of PAYROLL_CODES) {
      for (const userId of await this.holders.get().companyScopeHolders(tx, code)) ids.add(userId);
    }
    return [...ids];
  }
}
