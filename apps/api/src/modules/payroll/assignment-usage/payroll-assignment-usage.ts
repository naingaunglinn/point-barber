import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { AssignmentUsage } from '../../commission/index.js';
import { PayrollRunsRepository } from '../repositories/payroll-runs.repository.js';

// `AssignmentUsage` of `commission` (add-commission-plans design D1 · P5-RULE-03): an assignment is used once
// a commission result of a FINALIZED, PUBLISHED or PAID run references it. Registered in
// `PayrollModule.onModuleInit`; until runs are finalized (row 54) it finds no row, which is correct.
@Injectable()
export class PayrollAssignmentUsage implements AssignmentUsage {
  constructor(private readonly repository: PayrollRunsRepository) {}

  async usedIds(tx: Tx, assignmentIds: readonly string[]): Promise<ReadonlySet<string>> {
    return this.repository.usedAssignmentIds(tx, assignmentIds);
  }
}
