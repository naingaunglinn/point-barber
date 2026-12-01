import { Injectable } from '@nestjs/common';

import { type LoadedTarget, TargetResolvers, routeKey } from '../../../common/access/resolvers.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { StockMovementsRepository } from '../repositories/stock-movements.repository.js';

// The movement loader of the access guard (add-stock-levels-usage design D2 · API-PERM-02 · ADR-012):
// P6.STK.04 names `params.id→entity.branch_id`, so the guard asks this loader for the movement's branch
// before it decides; an unknown id, or one outside the caller's scope, is 404 (API-PERM-03). The guard runs
// before the pipes, so an id that is not a UUID is a missing row.

export const STOCK_MOVEMENT_ROUTES = [routeKey('GET', '/v1/stock-movements/:id')];

@Injectable()
export class StockAccess {
  constructor(private readonly movements: StockMovementsRepository) {}

  register(targets: TargetResolvers): void {
    targets.register(STOCK_MOVEMENT_ROUTES, (id) => this.target(id));
  }

  /** The movement's branch, or null when there is no such movement. */
  async target(id: string): Promise<LoadedTarget | null> {
    if (!isUuid(id)) return null;
    const branchId = await this.movements.branchOf(id);
    return branchId === null ? null : { branch_ids: [branchId] };
  }
}
