import type { GrantSet } from '../../../common/access/grant-set.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrivateRowClassifier } from './private-row-classifier.js';

// AuditVisibility (add-audit-log-screen design D2 · P8-RULE-06 · API-PERM-03 · owner AL-A = A): the one SQL
// predicate over the row alias `a`, used by the list, the single read and `related[]`, so a hidden row shows in none
// of them.
//
//   visible(row) = ( company(audit.view)
//                    OR row.branch_id = ANY(branches(audit.view))
//                    OR row.actor_user_id = me )
//                  AND for every private class the row belongs to: its key is held at company scope
//
// A code that is not in the permission catalogue is held by nobody, so its class stays hidden (reading 2). Being the
// author never opens a private row.

export const AUDIT_VIEW = 'audit.view';

export interface VisibilityInput {
  readonly grants: GrantSet;
  readonly userId: string;
  readonly salaryCategoryIds: readonly string[];
}

/** True when one of the codes is held through a company-scope assignment. */
const holdsAny = (grants: GrantSet, codes: readonly string[]): boolean =>
  codes.some((code) => grants.isCompany(code));

export class AuditVisibility {
  static predicate(input: VisibilityInput): Prisma.Sql {
    const { grants, userId } = input;
    const reach = grants.isCompany(AUDIT_VIEW)
      ? Prisma.sql`TRUE`
      : Prisma.sql`(a.actor_user_id = ${userId}::uuid
                    OR a.branch_id = ANY(${[...grants.branches(AUDIT_VIEW).branchIds]}::uuid[]))`;
    const closed = PrivateRowClassifier.classes(input.salaryCategoryIds)
      .filter((rule) => !holdsAny(grants, rule.anyOf))
      .map((rule) => Prisma.sql`NOT ${rule.matches}`);
    return closed.length === 0 ? reach : Prisma.sql`(${reach} AND ${Prisma.join(closed, ' AND ')})`;
  }
}
