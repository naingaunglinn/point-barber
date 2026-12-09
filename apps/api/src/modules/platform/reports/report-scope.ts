import { Injectable } from '@nestjs/common';
import { ErrorCode } from '@point/shared';

import { type GrantSet, type Scope, reaches } from '../../../common/access/grant-set.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { ReportBranchesRepository } from '../repositories/report-branches.repository.js';
import type { ReportScopeValue } from './report-definition.js';

// ReportScope.resolve (add-reports-sales task 1.5 · design D2 · P8-RULE-14 · ADR-012): the branches a report reads
// are those of the caller's grant of the report's code. No `branch_id` → every branch of the grant (the whole
// company for a company-scope grant); a `branch_id` the grant does not cover → 403 `out_of_scope` and nothing is
// read. A caller who holds the code for no branch is refused by the access guard first (403 `forbidden`,
// `context.required` = the code); the check here keeps the function safe on its own.
@Injectable()
export class ReportScope {
  constructor(private readonly branches: ReportBranchesRepository) {}

  async resolve(
    grants: GrantSet,
    code: string,
    requested: readonly string[] | undefined,
  ): Promise<ReportScopeValue> {
    if (!grants.has(code)) {
      throw new ProblemException(ErrorCode.FORBIDDEN, 403, { context: { required: code } });
    }
    return this.within(grants.branches(code), requested);
  }

  /**
   * The branches of a scope the request may read: the asked ones when the scope reaches them all (403
   * `out_of_scope` otherwise), else every branch of the scope. The export sources use this with the scope of
   * their module (`ExportPolicy` hands over a `Scope`, never the grants).
   */
  async within(scope: Scope, requested: readonly string[] | undefined): Promise<ReportScopeValue> {
    if (requested !== undefined && requested.length > 0) {
      const ids = [...new Set(requested)];
      if (!ids.every((id) => reaches(scope, id))) {
        throw new ProblemException(ErrorCode.OUT_OF_SCOPE, 403);
      }
      return { level: 'branches', branch_ids: ids };
    }
    if (scope.all) return { level: 'company', branch_ids: await this.branches.ids() };
    return { level: 'branches', branch_ids: [...scope.branchIds].sort() };
  }
}
