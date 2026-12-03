import { Injectable } from '@nestjs/common';
import { EmployeeStatus, RoleStatus, ScopeType, UserStatus } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { ROLE_CODES } from '../roles/company-admin.js';

// The recipient queries of the notifications emit (add-notifications-inbox design D1 · D4): user ids
// only, one parameterised query each, no loop over users (CG-DB-05 · CG-DB-09). "Holds a code" is
// GrantSet's definition (foundation D11): an unrevoked assignment, an ACTIVE unarchived role and an
// unarchived permission. `platform` reaches these through its `RecipientDirectory` port.

interface IdRow {
  readonly id: string;
}

/** Users who hold `code` through an active role assignment of the given scope type. */
const HOLDERS = (tx: Tx, code: string, scope: number, branchId: string | null) =>
  tx.$queryRaw<IdRow[]>`
    SELECT DISTINCT e.user_id::text AS id
      FROM employee_roles er
      JOIN employees e ON e.id = er.employee_id
      JOIN roles r ON r.id = er.role_id AND r.archived_at IS NULL AND r.status = ${RoleStatus.ACTIVE}
      JOIN role_permissions rp ON rp.role_id = r.id
      JOIN permissions p ON p.id = rp.permission_id AND p.archived_at IS NULL
     WHERE p.code = ${code} AND er.revoked_at IS NULL AND er.scope_type = ${scope}
       AND (${branchId}::uuid IS NULL OR EXISTS (
             SELECT 1 FROM employee_role_branches erb
              WHERE erb.employee_role_id = er.id AND erb.branch_id = ${branchId}::uuid))`;

@Injectable()
export class RecipientsRepository {
  async companyScopeHolders(tx: Tx, code: string): Promise<string[]> {
    return (await HOLDERS(tx, code, ScopeType.COMPANY, null)).map((row) => row.id);
  }

  async branchScopeHolders(tx: Tx, code: string, branchId: string): Promise<string[]> {
    return (await HOLDERS(tx, code, ScopeType.BRANCHES, branchId)).map((row) => row.id);
  }

  /** P1-RULE-12: a company-scope role that holds all five role codes. */
  async companyAdmins(tx: Tx): Promise<string[]> {
    const rows = await tx.$queryRaw<IdRow[]>`
      SELECT DISTINCT e.user_id::text AS id
        FROM employee_roles er
        JOIN employees e ON e.id = er.employee_id
        JOIN roles r ON r.id = er.role_id AND r.archived_at IS NULL AND r.status = ${RoleStatus.ACTIVE}
       WHERE er.revoked_at IS NULL AND er.scope_type = ${ScopeType.COMPANY}
         AND (SELECT count(DISTINCT p.code)
                FROM role_permissions rp
                JOIN permissions p ON p.id = rp.permission_id AND p.archived_at IS NULL
               WHERE rp.role_id = r.id AND p.code = ANY(${[...ROLE_CODES]}::text[])) = ${ROLE_CODES.length}`;
    return rows.map((row) => row.id);
  }

  /** The users whose employee has an `employee_branches` row of the branch open on `onDate`. */
  async staffAssignedTo(tx: Tx, branchId: string, onDate: string): Promise<string[]> {
    const rows = await tx.$queryRaw<IdRow[]>`
      SELECT DISTINCT e.user_id::text AS id
        FROM employee_branches eb
        JOIN employees e ON e.id = eb.employee_id
       WHERE eb.branch_id = ${branchId}::uuid AND eb.effective_from <= ${onDate}::date
         AND coalesce(eb.effective_to, ${onDate}::date) >= ${onDate}::date`;
    return rows.map((row) => row.id);
  }

  /** `staffAssignedTo`, narrowed to the given users. */
  async assignedTo(
    tx: Tx,
    userIds: readonly string[],
    branchId: string,
    onDate: string,
  ): Promise<string[]> {
    if (userIds.length === 0) return [];
    const rows = await tx.$queryRaw<IdRow[]>`
      SELECT DISTINCT e.user_id::text AS id
        FROM employee_branches eb
        JOIN employees e ON e.id = eb.employee_id
       WHERE e.user_id = ANY(${[...userIds]}::uuid[]) AND eb.branch_id = ${branchId}::uuid
         AND eb.effective_from <= ${onDate}::date
         AND coalesce(eb.effective_to, ${onDate}::date) >= ${onDate}::date`;
    return rows.map((row) => row.id);
  }

  /** D-DB-03: `users.status` ACTIVE or INVITED and `employees.status` ACTIVE. */
  async signInEligible(tx: Tx, userIds: readonly string[]): Promise<string[]> {
    if (userIds.length === 0) return [];
    const rows = await tx.$queryRaw<IdRow[]>`
      SELECT u.id::text AS id
        FROM users u
        JOIN employees e ON e.user_id = u.id
       WHERE u.id = ANY(${[...userIds]}::uuid[])
         AND u.status IN (${UserStatus.ACTIVE}, ${UserStatus.INVITED})
         AND e.status = ${EmployeeStatus.ACTIVE}`;
    return rows.map((row) => row.id);
  }
}
