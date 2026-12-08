import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The rows of a role assignment (P1.EMP.11 · P1-RULE-12): the roles to give and the new
// `employee_roles` / `employee_role_branches` rows. Written by `RoleAssignments` inside the caller's
// transaction.

export interface RoleWithCodes {
  readonly id: string;
  /** The codes of the role's live (not archived) permissions. */
  readonly codes: readonly string[];
}

export interface NewRoleAssignment {
  readonly id: string;
  readonly employeeId: string;
  readonly roleId: string;
  readonly scopeType: number;
  readonly branchIds: readonly { readonly id: string; readonly branchId: string }[];
}

@Injectable()
export class RoleAssignRepository {
  /** The roles of the company among `ids` that are not archived, with their permission codes. */
  async activeRolesWithCodes(
    tx: Tx,
    companyId: string,
    ids: readonly string[],
  ): Promise<RoleWithCodes[]> {
    const rows = await tx.roles.findMany({
      where: { id: { in: [...ids] }, company_id: companyId, archived_at: null },
      select: {
        id: true,
        role_permissions: {
          select: { permissions: { select: { code: true, archived_at: true } } },
        },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      codes: row.role_permissions
        .filter((link) => link.permissions.archived_at === null)
        .map((link) => link.permissions.code),
    }));
  }

  /** One unrevoked assignment, with its branches for scope 2. */
  async insert(tx: Tx, row: NewRoleAssignment, at: Date): Promise<void> {
    await tx.employee_roles.create({
      data: {
        id: row.id,
        employee_id: row.employeeId,
        role_id: row.roleId,
        scope_type: row.scopeType,
        assigned_at: at,
        created_at: at,
        updated_at: at,
      },
    });
    if (row.branchIds.length === 0) return;
    await tx.employee_role_branches.createMany({
      data: row.branchIds.map((branch) => ({
        id: branch.id,
        employee_role_id: row.id,
        branch_id: branch.branchId,
        created_at: at,
      })),
    });
  }
}
