import { Controller, Get, Param } from '@nestjs/common';
import {
  type PermissionDto,
  type RoleDto,
  type RoleListQuery,
  roleListQuerySchema,
} from '@point/shared';

import { CanView } from '../../../common/access/declarations.js';
import { ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { PermissionReader } from '../catalogue/permission-reader.js';
import { RoleDirectory } from './role-directory.js';

// The role endpoints of add-role-permission-matrix (P1.PERM.01 · P1.RL.01 / 03 · design D2): one access
// declaration each (API-PERM-02 · CG-API-02), one service call per handler (CG-API-01). The writes and the
// assignments come with their own routes in the later parts.
@Controller('v1')
export class RolesController {
  constructor(
    private readonly roles: RoleDirectory,
    private readonly permissions: PermissionReader,
  ) {}

  /** P1.PERM.01 — `role.view⁺` or `employee.view`, at any scope (the 403 names `role.view`, reading 14). */
  @Get('permissions')
  @CanView('role', { or: ['employee.view'] })
  listPermissions(): Promise<{ items: PermissionDto[] }> {
    return this.permissions.list();
  }

  /** P1.RL.01 — the same access; `include_archived` is open to either kind of caller (reading 8). */
  @Get('roles')
  @CanView('role', { or: ['employee.view'] })
  list(@ZQuery(roleListQuerySchema) query: RoleListQuery): Promise<{ items: RoleDto[] }> {
    return this.roles.list(query.include_archived);
  }

  /** P1.RL.03 — `role.view⁺` only: `employee.view` alone is not enough; an unknown id is 404. */
  @Get('roles/:id')
  @CanView('role')
  detail(@Param('id') id: string): Promise<RoleDto> {
    return this.roles.detail(id);
  }
}
