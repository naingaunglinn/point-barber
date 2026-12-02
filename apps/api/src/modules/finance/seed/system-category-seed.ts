import { Injectable } from '@nestjs/common';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { CurrentCompany } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import { ExpenseCategoriesRepository } from '../repositories/expense-categories.repository.js';
import { planSystemCategories } from './category-presets.js';

// The base-seed step `system expense categories` (order 50 — after the cancel reasons 40), every
// environment and every start: payroll, purchases and the transport reason post into these rows, so a
// missing one is put back; an existing one is never changed (add-finance-master-lists design D3 step 1 ·
// D-FIN-02 · F-P7-01).

@Injectable()
export class SystemCategorySeed {
  constructor(
    private readonly repository: ExpenseCategoriesRepository,
    private readonly company: CurrentCompany,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  /** Inserts the missing system categories; one `finance_category.create` SYSTEM_JOB row each. */
  async ensure(tx: Tx): Promise<void> {
    const companyId = await this.company.id(tx);
    const rows = planSystemCategories({
      present: await this.repository.codes(tx, companyId),
      lastSortOrder: await this.repository.highestSortOrder(tx, companyId),
    });
    const now = this.clock.now();
    for (const preset of rows) {
      const id = uuidV7(now.getTime());
      await this.repository.insert(tx, { id, company_id: companyId, ...preset }, now);
      // A company master row: no branch (P7-RULE-19 · API-AUD-01).
      this.audit.emitSystem({
        action: 'finance_category.create',
        entity_type: 'expense_categories',
        entity_id: id,
        after: { ...preset },
      });
    }
  }
}
