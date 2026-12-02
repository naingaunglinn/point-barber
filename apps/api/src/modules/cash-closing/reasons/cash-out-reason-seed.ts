import { Injectable } from '@nestjs/common';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { StarterCategories } from '../../finance/index.js';
import { CurrentCompany } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import { CashOutReasonsRepository } from '../repositories/cash-out-reasons.repository.js';
import { planCashOutReasonSeed } from './cash-out-reason-presets.js';

// The base-seed step `cash-out reasons` (order 60 — after the system expense categories 50), every
// environment: a company that has no reason gets the starter categories and the eleven reasons in one
// transaction (add-finance-master-lists design D3 step 2 · D-FIN-08 · P7-RULE-13).

@Injectable()
export class CashOutReasonSeed {
  constructor(
    private readonly repository: CashOutReasonsRepository,
    private readonly starters: StarterCategories,
    private readonly company: CurrentCompany,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  /** Inserts what the planner returns; one `cash_out_reason.create` SYSTEM_JOB row each. */
  async ensure(tx: Tx): Promise<void> {
    const companyId = await this.company.id(tx);
    const presets = planCashOutReasonSeed({ rows: await this.repository.count(tx, companyId) });
    if (presets.length === 0) return;
    const categories = await this.starters.ensure(tx);
    const now = this.clock.now();
    for (const { category, system_code: _systemCode, ...preset } of presets) {
      const id = uuidV7(now.getTime());
      const row = {
        ...preset,
        expense_category_id: category === null ? null : categories[category],
      };
      await this.repository.insert(tx, { id, company_id: companyId, ...row }, now);
      // A company master row: no branch (P7-RULE-19 · API-AUD-01).
      this.audit.emitSystem({
        action: 'cash_out_reason.create',
        entity_type: 'cash_out_reasons',
        entity_id: id,
        after: { ...row },
      });
    }
  }
}
