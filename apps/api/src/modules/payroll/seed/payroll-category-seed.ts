import { Injectable } from '@nestjs/common';
import { PayrollLineKind, PayrollSystemCode } from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { CurrentCompany } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import { PAYROLL_CATEGORY_CREATE } from '../categories/payroll-categories.js';
import { PayrollCategoriesRepository } from '../repositories/payroll-categories.repository.js';

// The eight system payroll categories of the base seed (F-P5-03 · D-PAYR-03 · add-salaries-pay-tab design
// D8 · proposal reading 13), every environment: a code the company lacks is inserted with `sort_order` =
// code, ACTIVE; an existing row — renamed or moved by the Admin — is never changed. The kinds follow
// payroll_line_categories_system_kind_chk (1 – 2 EARNING, 3 – 8 DEDUCTION). Names confirmed by Dev 2,
// 07/Dec/2026.
const SYSTEM_CATEGORIES = [
  [PayrollSystemCode.BASIC, PayrollLineKind.EARNING, 'အခြေခံလစာ', 'Basic salary'],
  [PayrollSystemCode.COMMISSION, PayrollLineKind.EARNING, 'ကော်မရှင်', 'Commission'],
  [
    PayrollSystemCode.COMMISSION_REVERSAL,
    PayrollLineKind.DEDUCTION,
    'ကော်မရှင် ပြန်နုတ်',
    'Commission reversal',
  ],
  [PayrollSystemCode.LATE, PayrollLineKind.DEDUCTION, 'နောက်ကျ', 'Late'],
  [PayrollSystemCode.ABSENT, PayrollLineKind.DEDUCTION, 'ပျက်ကွက်', 'Absent'],
  [PayrollSystemCode.UNPAID_LEAVE, PayrollLineKind.DEDUCTION, 'လစာမဲ့ ခွင့်', 'Unpaid leave'],
  [
    PayrollSystemCode.ADVANCE_REPAYMENT,
    PayrollLineKind.DEDUCTION,
    'ကြိုတင်ငွေ ပြန်ဆပ်',
    'Advance repayment',
  ],
  [
    PayrollSystemCode.LOAN_REPAYMENT,
    PayrollLineKind.DEDUCTION,
    'ချေးငွေ ပြန်ဆပ်',
    'Loan repayment',
  ],
] as const;

@Injectable()
export class PayrollCategorySeed {
  constructor(
    private readonly repository: PayrollCategoriesRepository,
    private readonly company: CurrentCompany,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  /** Inserts the missing system codes 1 – 8; one `payroll_category.create` system row each. */
  async ensure(tx: Tx): Promise<void> {
    const companyId = await this.company.id(tx);
    const existing = await this.repository.systemCodes(tx, companyId);
    const now = this.clock.now();
    for (const [system_code, kind, name_mm, name_en] of SYSTEM_CATEGORIES) {
      if (existing.has(system_code)) continue;
      const category = { name_mm, name_en, kind, system_code, sort_order: system_code };
      const id = uuidV7(now.getTime());
      await this.repository.insertSystem(tx, { id, company_id: companyId, ...category }, now);
      // A company master row: no branch (P5-RULE-19 · API-AUD-01).
      this.audit.emitSystem({
        action: PAYROLL_CATEGORY_CREATE,
        entity_type: 'payroll_line_categories',
        entity_id: id,
        after: { ...category, status: 1 },
      });
    }
  }
}
