import { Injectable } from '@nestjs/common';
import { PERMISSIONS } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { RecipientDirectory } from '../../platform/index.js';

// The users a `payroll.run_updated` reaches (design D8 · API-RT-02): the company-scope holders of any `payroll.*`
// code — the union over the codes of the catalogue (finalize and pay join it when their change adds the codes),
// de-duplicated. A branch-scope holder and an employee without a code are in no room.

const PAYROLL_CODES = PERMISSIONS.filter((entry) => entry.module === 'payroll').map(
  (entry) => entry.code,
);

@Injectable()
export class PayrollRunRecipients {
  constructor(private readonly holders: RecipientDirectory) {}

  async userIds(tx: Tx): Promise<string[]> {
    const ids = new Set<string>();
    for (const code of PAYROLL_CODES) {
      for (const userId of await this.holders.get().companyScopeHolders(tx, code)) ids.add(userId);
    }
    return [...ids];
  }
}
