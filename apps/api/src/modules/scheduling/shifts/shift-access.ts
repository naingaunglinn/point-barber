import { Injectable } from '@nestjs/common';

import { type LoadedTarget, TargetResolvers, routeKey } from '../../../common/access/resolvers.js';
import { inReadScope, toReadScope } from '../../../common/access/read-scope.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { ShiftWritesRepository } from '../repositories/shift-writes.repository.js';

// The shift loader of the access guard (add-schedule-roster design D2 · API-PERM-02 · ADR-012): P2.SHF.04 /
// 05 name `params.id→entity.branch_id`, so the guard asks this loader for the shift's branch. An id that is
// not a UUID, that no shift has, or whose branch lies outside the caller's read scope is a missing row — 404
// `not_found` before the access decision (spec "a shift id outside the caller's read scope"); a branch inside
// the read scope that the caller's code does not cover is the guard's 403 `forbidden`. The guard builds the
// caller's grants before it resolves a target, so the read scope is on the request context.

export const SHIFT_ROUTES = [
  routeKey('PATCH', '/v1/schedule/shifts/:id'),
  routeKey('POST', '/v1/schedule/shifts/:id/archive'),
];

@Injectable()
export class ShiftAccess {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rows: ShiftWritesRepository,
  ) {}

  register(targets: TargetResolvers): void {
    targets.register(SHIFT_ROUTES, (id) => this.target(id));
  }

  async target(id: string): Promise<LoadedTarget | null> {
    if (!isUuid(id)) return null;
    const shift = await this.rows.find(this.prisma, id);
    if (shift === null) return null;
    const scope = RequestContext.current()?.grants?.readScope;
    if (scope !== undefined && !inReadScope(toReadScope(scope), shift.branch_id)) return null;
    return { branch_ids: [shift.branch_id] };
  }
}
