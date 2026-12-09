import { Controller, Get, HttpCode, Param, Post, Res } from '@nestjs/common';
import {
  type RoleAssignBody,
  type RoleAssignmentView,
  type RoleRevokeBody,
  roleAssignSchema,
  roleRevokeSchema,
} from '@point/shared';
import type { Response } from 'express';

import { Can, CanView } from '../../../common/access/declarations.js';
import { ZBody } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { EMPLOYEE_ROLE_REVOKE, EmployeeRoles } from './employee-roles.js';
import { EMPLOYEE_ROLE_ASSIGN } from '../employees/employee-creator.js';

// The role routes of one employee (P1.EMP.10 / 11 / 11b · add-role-permission-matrix design D2): one access declaration
// each, one service call per handler. Assigning and revoking name `role.assign` at the employee's target set (P1-RULE-11)
// and at the branches of the assignment (P1-RULE-13); the no-escalation rule is in the service (D3).
@Controller('v1/employees')
export class EmployeeRolesController {
  constructor(private readonly roles: EmployeeRoles) {}

  /** P1.EMP.10 — any code of the module `employee` over the employee, or the employee's own record. */
  @Get(':id/roles')
  @CanView('employee', { target: 'employee:id', orSelf: 'employee.id' })
  list(@Param('id') id: string): Promise<{ items: RoleAssignmentView[] }> {
    return this.roles.list(id);
  }

  /** P1.EMP.11 — 201 `RoleAssignment` with `Location`; an empty or missing branch list reaches company scope only. */
  @Post(':id/roles')
  @Can('role.assign', { branch: 'body.branch_ids[]', target: 'employee:id' })
  @Audited({ actions: [EMPLOYEE_ROLE_ASSIGN], target: 'employee' })
  async assign(
    @Param('id') id: string,
    @ZBody(roleAssignSchema) body: RoleAssignBody,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RoleAssignmentView> {
    const assignment = await this.roles.assign(id, body);
    res.location(`/api/v1/employees/${id}/roles/${assignment.id}`);
    return assignment;
  }

  /** P1.EMP.11b — the branches of the assignment, from the loader of the route key; another employee's assignment is 404. */
  @Post(':id/roles/:assignment_id/revoke')
  @HttpCode(200)
  @Can('role.assign', { branch: 'params.assignment_id→entity.branch_ids', target: 'employee:id' })
  @Audited({ actions: [EMPLOYEE_ROLE_REVOKE], target: 'employee' })
  revoke(
    @Param('id') id: string,
    @Param('assignment_id') assignmentId: string,
    @ZBody(roleRevokeSchema) body: RoleRevokeBody,
  ): Promise<RoleAssignmentView> {
    return this.roles.revoke(id, assignmentId, body);
  }
}
