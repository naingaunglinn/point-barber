import { Controller, Get, HttpCode, Param, Patch, Post, Put, Res } from '@nestjs/common';
import {
  type PermissionDto,
  type RoleCreateBody,
  type RoleDto,
  type RoleListQuery,
  type RolePermissionsBody,
  type RoleUpdateBody,
  roleCreateSchema,
  roleListQuerySchema,
  rolePermissionsSchema,
  roleUpdateSchema,
} from '@point/shared';
import type { Response } from 'express';

import { Can, CanView } from '../../../common/access/declarations.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { PermissionReader } from '../catalogue/permission-reader.js';
import { Audited } from '../../platform/index.js';
import { RoleDirectory } from './role-directory.js';
import { ROLE_ARCHIVE, ROLE_CREATE, ROLE_PERMISSIONS_SET, ROLE_UPDATE, Roles } from './roles.js';

// The role endpoints of add-role-permission-matrix (P1.PERM.01 · P1.RL.01 – 05 · design D2): one access
// declaration each (API-PERM-02 · CG-API-02), one service call per handler (CG-API-01). The archive and
// the assignments come with their own routes in the later parts.
@Controller('v1')
export class RolesController {
  constructor(
    private readonly roles: RoleDirectory,
    private readonly permissions: PermissionReader,
    private readonly writes: Roles,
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

  /** P1.RL.02 — company master: `role.create` at company scope; 201 + Location (API-DATA-10). */
  @Post('roles')
  @Can('role.create', { level: 'company' })
  @Audited({ actions: [ROLE_CREATE] })
  async create(
    @ZBody(roleCreateSchema) body: RoleCreateBody,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RoleDto> {
    const role = await this.writes.create(body);
    res.location(`/api/v1/roles/${role.id}`);
    return role;
  }

  /** P1.RL.04 — rename and describe: `role.update` at company scope; only the members sent. */
  @Patch('roles/:id')
  @Can('role.update', { level: 'company' })
  @Audited({ actions: [ROLE_UPDATE] })
  update(@Param('id') id: string, @ZBody(roleUpdateSchema) body: RoleUpdateBody): Promise<RoleDto> {
    return this.writes.update(id, body);
  }

  /** P1.RL.05 — the whole permission set replaced; effective on every holder's next request (D-ROLE-06). */
  @Put('roles/:id/permissions')
  @HttpCode(200)
  @Can('role.update', { level: 'company' })
  @Audited({ actions: [ROLE_PERMISSIONS_SET] })
  setPermissions(
    @Param('id') id: string,
    @ZBody(rolePermissionsSchema) body: RolePermissionsBody,
  ): Promise<RoleDto> {
    return this.writes.setPermissions(id, body);
  }

  /** P1.RL.06 — company master: `role.delete` at company scope; 200 `Role`, an archived role stays archived. */
  @Post('roles/:id/archive')
  @HttpCode(200)
  @Can('role.delete', { level: 'company' })
  @Audited({ actions: [ROLE_ARCHIVE] })
  archive(@Param('id') id: string): Promise<RoleDto> {
    return this.writes.archive(id);
  }
}
