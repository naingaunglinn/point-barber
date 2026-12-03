import { Injectable } from '@nestjs/common';
import { ErrorCode } from '@point/shared';

import type { GrantSet } from '../../../common/access/grant-set.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { ReportBranchesRepository } from '../repositories/report-branches.repository.js';
import type { ReportScopeValue } from './report-definition.js';

// PrivateScope.resolve (add-reports-operations task 1.5 · design D2 · P5-RULE-01 · P8.RPT.08): the scope of the
// private report ⑦ and of its export. Private data is company-scope only (ADR-012): no grant of the code → 403
// `forbidden` (`context.required` = the code); a grant only at branch scope → 403 `company_scope_required`, with or
// without `branch_id`; a company grant → every branch of the company. A listed `branch_id` narrows the
// branch-split members of ⑦ only (the report reads it from its own query), never this scope.
@Injectable()
export class PrivateScope {
  constructor(private readonly branches: ReportBranchesRepository) {}

  async resolve(grants: GrantSet, code: string): Promise<ReportScopeValue> {
    if (!grants.has(code)) {
      throw new ProblemException(ErrorCode.FORBIDDEN, 403, { context: { required: code } });
    }
    if (!grants.isCompany(code)) {
      throw new ProblemException(ErrorCode.COMPANY_SCOPE_REQUIRED, 403);
    }
    return { level: 'company', branch_ids: await this.branches.ids() };
  }
}
