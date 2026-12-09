import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type RoleAssignBody,
  type RoleAssignmentView,
  type RoleRevokeBody,
  ScopeType,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { isRoleAssignmentTaken } from '../../../common/database/errors.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { Audit } from '../../platform/index.js';
import { CurrentCompany } from '../company/current-company.js';
import { RoleAssignmentRepository } from '../repositories/role-assignment.repository.js';
import { CompanyAdmin } from './company-admin.js';
import { RoleEvents } from './role-events.js';
import { EMPLOYEE_ROLE_ASSIGN } from '../employees/employee-creator.js';
import { RoleAssignments } from './role-assignments.js';

export const EMPLOYEE_ROLE_REVOKE = 'employee.role_revoke';

const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);

// The role routes of one employee (P1.EMP.10 / 11 / 11b · add-role-permission-matrix design D5 steps 5 – 6 · D3). The
// guard has decided the code and the reach (the employee's target set and the assignment's branches); here: the locks
// (`coadmin` first on a revoke, the role row `FOR SHARE`, the employee row `FOR UPDATE`), existence, no escalation
// (`RoleAssignments.assign`), the unique index of one active assignment per role, the last-admin check and the audit row.
@Injectable()
export class EmployeeRoles {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly repository: RoleAssignmentRepository,
    private readonly assignments: RoleAssignments,
    private readonly admin: CompanyAdmin,
    private readonly company: CurrentCompany,
    private readonly audit: Audit,
    private readonly clock: Clock,
    private readonly roleEvents: RoleEvents,
  ) {}

  /** P1.EMP.10 — unrevoked and revoked, in one statement. */
  list(employeeId: string): Promise<{ items: RoleAssignmentView[] }> {
    return this.runner.snapshot(async (tx) => ({
      items: isUuid(employeeId) ? await this.repository.listOf(tx, employeeId) : [],
    }));
  }

  /** P1.EMP.11 — 201 `RoleAssignment`; 404 for an unknown or archived role, an unknown employee or an unknown branch. */
  assign(employeeId: string, body: RoleAssignBody): Promise<RoleAssignmentView> {
    return this.runner.run(async (tx) => {
      if (!(await this.repository.shareLockActiveRole(tx, body.role_id))) throw notFound();
      const userId = isUuid(employeeId) ? await this.repository.lockEmployee(tx, employeeId) : null;
      if (userId === null) throw notFound();
      const branchIds =
        body.scope_type === ScopeType.BRANCHES ? [...new Set(body.branch_ids ?? [])] : [];
      if (
        branchIds.length > 0 &&
        (await this.repository.countBranches(tx, branchIds)) !== branchIds.length
      ) {
        throw notFound();
      }
      let assignedId: string;
      try {
        const [assigned] = await this.assignments.assign(tx, {
          companyId: await this.company.id(tx),
          employeeId,
          items: [{ role_id: body.role_id, scope_type: body.scope_type, branch_ids: branchIds }],
          now: this.clock.now(),
        });
        if (assigned === undefined) throw new Error('RoleAssignments.assign returned nothing');
        assignedId = assigned.id;
      } catch (error) {
        if (isRoleAssignmentTaken(error)) {
          throw new ProblemException(ErrorCode.ALREADY_EXISTS, 409, {
            context: { field: 'role_id' },
          });
        }
        throw error;
      }
      const view = await this.view(tx, employeeId, assignedId);
      await this.audit.emit({
        action: EMPLOYEE_ROLE_ASSIGN,
        entity_type: 'employee_roles',
        entity_id: assignedId,
        employee_id: employeeId,
        before: null,
        after: {
          employee_id: employeeId,
          role_id: view.role.id,
          scope_type: view.scope_type,
          branch_ids: view.branch_ids,
        },
      });
      this.roleEvents.roleChanged([userId]);
      return view;
    });
  }

  /**
   * P1.EMP.11b — design D5 step 6: `coadmin` → the employee row → the assignment row (404 unless it is the employee's)
   * → an assignment already revoked is returned as it is → the last-admin check → `revoked_at`. A revoke is allowed for
   * an INACTIVE, RESIGNED or TERMINATED employee (RM2).
   */
  revoke(
    employeeId: string,
    assignmentId: string,
    body: RoleRevokeBody,
  ): Promise<RoleAssignmentView> {
    return this.runner.run(async (tx) => {
      if (!isUuid(employeeId) || !isUuid(assignmentId)) throw notFound();
      await this.admin.lock(tx, await this.company.id(tx));
      const userId = await this.repository.lockEmployee(tx, employeeId);
      if (userId === null) throw notFound();
      const row = await this.repository.lockAssignment(tx, employeeId, assignmentId);
      if (row === null) throw notFound();
      if (row.revoked_at !== null) {
        this.audit.skip();
        return this.view(tx, employeeId, assignmentId);
      }
      if (await this.admin.wouldLeaveNone(tx, { kind: 'revoke', assignmentId })) {
        throw new ProblemException(ErrorCode.LAST_ADMIN, 409);
      }
      await this.repository.markRevoked(tx, assignmentId, this.clock.now());
      const view = await this.view(tx, employeeId, assignmentId);
      await this.audit.emit({
        action: EMPLOYEE_ROLE_REVOKE,
        entity_type: 'employee_roles',
        entity_id: assignmentId,
        employee_id: employeeId,
        before: { revoked_at: null },
        after: {
          employee_id: employeeId,
          role_id: view.role.id,
          scope_type: view.scope_type,
          branch_ids: view.branch_ids,
          revoked_at: view.revoked_at,
          ...(body.reason === undefined || body.reason === '' ? {} : { reason: body.reason }),
        },
      });
      this.roleEvents.roleChanged([userId]);
      return view;
    });
  }

  private async view(
    tx: Parameters<RoleAssignmentRepository['viewOf']>[0],
    employeeId: string,
    id: string,
  ) {
    const view = await this.repository.viewOf(tx, employeeId, id);
    if (view === null) throw new Error(`assignment ${id} vanished inside its own transaction`);
    return view;
  }
}
