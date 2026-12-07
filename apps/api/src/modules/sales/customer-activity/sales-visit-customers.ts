import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { VisitCustomerCounts, VisitCustomersPort } from '../../booking/index.js';
import { CustomerActivityRepository } from '../repositories/customer-activity.repository.js';

// booking's `VisitCustomersPort`, implemented by sales (add-reports-operations task 3.3 · design D5): the customer
// members of report ⑨ — served, returning and unidentified visits — over FINISHED visits by the sale's business date.
@Injectable()
export class SalesVisitCustomers implements VisitCustomersPort {
  constructor(private readonly repository: CustomerActivityRepository) {}

  counts(
    db: Tx,
    input: { readonly branchIds: readonly string[]; readonly from: string; readonly to: string },
  ): Promise<VisitCustomerCounts> {
    return this.repository.visitCustomerCounts(db, input);
  }
}
