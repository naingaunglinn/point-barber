import { Injectable } from '@nestjs/common';

import { type LoadedTarget, TargetResolvers, routeKey } from '../../../common/access/resolvers.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { StockCountsRepository } from '../repositories/stock-counts.repository.js';

// The count loader of the access guard (add-stock-counts design D1 · D2 · API-PERM-02 · ADR-012): the routes with
// `params.id→entity.branch_id` ask it for the count's branch before the guard decides; an unknown id, or one
// outside the caller's scope, is 404 on a read (API-PERM-03) and 403 `forbidden` on a write (CN7). The guard runs
// before the pipes, so an id that is not a UUID is a missing row.

export const COUNT_ROUTES = [
  routeKey('GET', '/v1/stock-counts/:id'),
  routeKey('PATCH', '/v1/stock-counts/:id/items'),
  routeKey('POST', '/v1/stock-counts/:id/items'),
  routeKey('GET', '/v1/stock-counts/:id/review'),
  routeKey('POST', '/v1/stock-counts/:id/post'),
  routeKey('POST', '/v1/stock-counts/:id/cancel'),
];

@Injectable()
export class CountAccess {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: StockCountsRepository,
  ) {}

  register(targets: TargetResolvers): void {
    targets.register(COUNT_ROUTES, (id) => this.target(id));
  }

  /** The count's branch, or null when there is no such count. */
  async target(id: string): Promise<LoadedTarget | null> {
    if (!isUuid(id)) return null;
    const branchId = await this.repository.branchOf(this.prisma, id);
    return branchId === null ? null : { branch_ids: [branchId] };
  }
}
