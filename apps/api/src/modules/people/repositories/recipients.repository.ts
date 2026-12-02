import { Injectable } from '@nestjs/common';
import { RoleStatus, ScopeType } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';

// Who holds a permission code (add-notifications-inbox design D4 — created by add-receivables task 3.6,
// the first merge creates it). The grant definition is GrantSet's (foundation D11): an unrevoked
// assignment of an ACTIVE, unarchived role whose permission is unarchived.

@Injectable()
export class RecipientsRepository {
  /** The users whose employee holds `code` through a company-scope assignment, ordered by id. */
  async companyScopeHolders(db: Tx, code: string): Promise<string[]> {
    const rows = await db.$queryRaw<{ user_id: string }[]>`
      SELECT DISTINCT e.user_id::text AS user_id
      FROM employee_roles er
      JOIN roles r ON r.id = er.role_id
      JOIN role_permissions rp ON rp.role_id = er.role_id
      JOIN permissions p ON p.id = rp.permission_id
      JOIN employees e ON e.id = er.employee_id
      WHERE p.code = ${code}
        AND er.scope_type = ${ScopeType.COMPANY}
        AND er.revoked_at IS NULL
        AND p.archived_at IS NULL
        AND r.archived_at IS NULL
        AND r.status = ${RoleStatus.ACTIVE}
      ORDER BY 1`;
    return rows.map((row) => row.user_id);
  }
}
