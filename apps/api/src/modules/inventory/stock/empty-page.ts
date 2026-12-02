import type { CursorPage } from '@point/shared';

import { type ReadScope, inReadScope } from '../../../common/access/read-scope.js';

/** A list whose `branch_id` is outside the caller's read scope answers an empty page, never an error (API-PERM-03). */
export const EMPTY_PAGE: CursorPage<never> = { items: [], next_cursor: null, total: 0 };

/** True when the list must answer the empty page: a branch was asked for and the caller does not reach it. */
export function outsideScope(scope: ReadScope, branchId: string | undefined): boolean {
  return branchId !== undefined && !inReadScope(scope, branchId);
}
