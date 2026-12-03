import { Injectable } from '@nestjs/common';

import { type LoadedTarget, TargetResolvers, routeKey } from '../../../common/access/resolvers.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { CashOutsRepository } from '../repositories/cash-outs.repository.js';

// The loader the access guard calls for `params.id→entity.branch_id` on the cash-out write routes
// (design D2 · API-PERM-02). The guard runs before the pipes, so an id that is not a UUID is a missing row.

export const CASH_OUT_ROUTES = [
  routeKey('PATCH', '/v1/cash-outs/:id'),
  routeKey('POST', '/v1/cash-outs/:id/cancel'),
];

@Injectable()
export class CashOutAccess {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: CashOutsRepository,
  ) {}

  register(targets: TargetResolvers): void {
    targets.register(CASH_OUT_ROUTES, (id) => this.target(id));
  }

  private async target(id: string): Promise<LoadedTarget | null> {
    if (!isUuid(id)) return null;
    const row = await this.repository.byId(this.prisma, id);
    return row === null ? null : { branch_ids: [row.branch_id] };
  }
}
