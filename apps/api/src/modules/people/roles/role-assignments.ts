import { Injectable } from '@nestjs/common';
import { ErrorCode, ScopeType, type RoleAssignmentInput } from '@point/shared';

import type { GrantSet } from '../../../common/access/grant-set.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import {
  RoleAssignRepository,
  type RoleWithCodes,
} from '../repositories/role-assign.repository.js';
import { CompanyAdmin } from './company-admin.js';

export const ROLE_ASSIGN = 'role.assign';

export interface RoleAssignmentSpec {
  readonly companyId: string;
  readonly employeeId: string;
  readonly items: readonly RoleAssignmentInput[];
  readonly now: Date;
}

export interface AssignedRole {
  readonly id: string;
  readonly role_id: string;
  readonly scope_type: number;
  readonly branch_ids: readonly string[];
}

// Role assignments for one employee (P1.EMP.02 · P1.EMP.11 · P1-RULE-12 · D-ROLE-05 · API-PERM-06), in
// the caller's transaction. The no-escalation rule: a company admin gives any role; anyone else gives
// only a role whose codes they all hold, at company scope for a company assignment and over branches
// their own grant of each code reaches for a branch assignment; their `role.assign` grant must reach
// the assignment the same way, whatever codes the role has. Nothing is written on a refusal.
@Injectable()
export class RoleAssignments {
  constructor(
    private readonly repository: RoleAssignRepository,
    private readonly admin: CompanyAdmin,
  ) {}

  async assign(tx: Tx, spec: RoleAssignmentSpec): Promise<AssignedRole[]> {
    if (spec.items.length === 0) return [];
    const context = RequestContext.current();
    const grants = context?.grants;
    if (grants === undefined) throw new Error('RoleAssignments.assign: the guard set no grants');
    if (!grants.has(ROLE_ASSIGN)) {
      throw new ProblemException(ErrorCode.FORBIDDEN, 403, { context: { required: ROLE_ASSIGN } });
    }
    const ids = spec.items.map((item) => item.role_id);
    const roles = new Map<string, RoleWithCodes>(
      (await this.repository.activeRolesWithCodes(tx, spec.companyId, ids)).map((role) => [
        role.id,
        role,
      ]),
    );
    if (ids.some((id) => !roles.has(id))) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    if (new Set(ids).size !== ids.length) {
      throw new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
    }
    const callerId = context?.employee_id;
    const isAdmin = callerId !== undefined && (await this.admin.isCompanyAdmin(callerId, tx));
    const assigned: AssignedRole[] = [];
    for (const item of spec.items) {
      const branchIds = item.scope_type === ScopeType.BRANCHES ? [...new Set(item.branch_ids)] : [];
      const role = roles.get(item.role_id);
      if (
        !isAdmin &&
        role !== undefined &&
        !this.mayGive(grants, role, item.scope_type, branchIds)
      ) {
        throw new ProblemException(ErrorCode.FORBIDDEN, 403);
      }
      const id = uuidV7(spec.now.getTime());
      await this.repository.insert(
        tx,
        {
          id,
          employeeId: spec.employeeId,
          roleId: item.role_id,
          scopeType: item.scope_type,
          branchIds: branchIds.map((branchId) => ({ id: uuidV7(spec.now.getTime()), branchId })),
        },
        spec.now,
      );
      assigned.push({
        id,
        role_id: item.role_id,
        scope_type: item.scope_type,
        branch_ids: branchIds,
      });
    }
    return assigned;
  }

  // The scope part applies to every role, one without codes too (P1.EMP.11 · P1-RULE-13): the caller's
  // `role.assign` must reach the assignment — company scope for a company one, each listed branch
  // otherwise. Then each code of the role must reach it as well (P1-RULE-12).
  private mayGive(
    grants: GrantSet,
    role: RoleWithCodes,
    scopeType: number,
    branchIds: readonly string[],
  ): boolean {
    return [ROLE_ASSIGN, ...role.codes].every((code) =>
      scopeType === ScopeType.COMPANY
        ? grants.isCompany(code)
        : branchIds.every((branchId) => grants.covers(code, branchId)),
    );
  }
}
