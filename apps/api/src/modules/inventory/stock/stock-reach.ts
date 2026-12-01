import { ErrorCode } from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import type { GrantSet } from '../../../common/access/grant-set.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';

// What the access guard cannot say for the stock routes (add-stock-levels-usage design D2 · API-PERM-03
// v1.6 · P6-RULE-06): the usage and the recompute declare no branch path — `@Can` with an optional empty
// path would answer 403 `company_scope_required` to a barber who sends no `branch_id` (decide() row 5) — so
// the branch is checked here, after the guard, once the service knows it.

/** The caller's grants as the access guard built them. */
export function callerGrants(): GrantSet {
  const grants = RequestContext.current()?.grants;
  if (grants === undefined) throw new Error('stock: the access guard built no grant set');
  return grants;
}

/** The signed-in user and employee of the request. */
export function callerActor(): Actor {
  const context = RequestContext.current();
  if (context?.user_id === undefined || context.employee_id === undefined) {
    throw new Error('stock: the request has no signed-in caller');
  }
  return { user_id: context.user_id, employee_id: context.employee_id };
}

/**
 * P6.STK.05: the usage branch must be covered by the caller's `stock.usage` grant — 403 `out_of_scope`, the
 * answer P6-RULE-06 names (not `forbidden`).
 */
export function assertUsageBranch(grants: GrantSet, branchId: string): void {
  if (!grants.covers('stock.usage', branchId)) {
    throw new ProblemException(ErrorCode.OUT_OF_SCOPE, 403);
  }
}

/**
 * P6.STK.08: a `branch_id` sent must be covered by the caller's `stock.update` — 403 `forbidden` with
 * `context.required` (API-PERM-03 v1.6). An omitted or null branch passes: it means every branch the grant
 * covers (design D11).
 */
export function assertRecomputeBranch(grants: GrantSet, branchId: string | null | undefined): void {
  if (branchId === undefined || branchId === null) return;
  if (!grants.covers('stock.update', branchId)) {
    throw new ProblemException(ErrorCode.FORBIDDEN, 403, { context: { required: 'stock.update' } });
  }
}
