import { Injectable } from '@nestjs/common';
import { CommissionPlanStatus } from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { CurrentCompany } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import { CommissionPlansRepository } from '../repositories/commission-plans.repository.js';
import { PLAN_CREATE, PLAN_ENTITY, planImage } from './commission-plan-writes.js';

// The base-seed step `commission plans` (order 50, after the cancel reasons 40): the company's first plan
// "Point ပုံမှန်" (D-COM-01 "seed data" · owner reading 4 = A · design D10). The seed creates it only when the
// company has no commission plan row at all: an archived row counts, and so does a renamed plan or any other
// plan, so a plan the Admin renamed, archived or replaced is never given a second one and no marker column
// is needed.

export const POINT_PLAN_NAME = 'Point ပုံမှန်';

@Injectable()
export class CommissionPlanSeed {
  constructor(
    private readonly repository: CommissionPlansRepository,
    private readonly company: CurrentCompany,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  async ensure(tx: Tx): Promise<void> {
    const companyId = await this.company.id(tx);
    if ((await this.repository.count(tx, companyId)) > 0) return;
    const now = this.clock.now();
    const plan = await this.repository.insertWithTiers(
      tx,
      {
        id: uuidV7(now.getTime()),
        company_id: companyId,
        name_mm: POINT_PLAN_NAME,
        name_en: null,
        description_mm: null,
        status: CommissionPlanStatus.ACTIVE,
      },
      [
        {
          id: uuidV7(now.getTime()),
          tier_order: 1,
          from_amount: 0n,
          to_amount: 2_250_000n,
          rate_percent: '15',
        },
        {
          id: uuidV7(now.getTime()),
          tier_order: 2,
          from_amount: 2_250_000n,
          to_amount: null,
          rate_percent: '20',
        },
      ],
      now,
    );
    // A company master row: no branch (P5-RULE-19 · API-AUD-01).
    this.audit.emitSystem({
      action: PLAN_CREATE,
      entity_type: PLAN_ENTITY,
      entity_id: plan.id,
      after: planImage(plan),
    });
  }
}
