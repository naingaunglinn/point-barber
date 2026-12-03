import { Injectable } from '@nestjs/common';

import { type LoadedTarget, TargetResolvers, routeKey } from '../../../common/access/resolvers.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { RefundsRepository } from '../repositories/refunds.repository.js';

// The refund loader of the access guard (add-refunds design D2 · API-PERM-02 · ADR-012): P4.RFD.03 names
// `params.id→entity.branch_id`, so the guard asks this loader for the refund's branch before it decides;
// an unknown id, or one outside the caller's scope, is 404 (API-PERM-03). The guard runs before the
// pipes, so an id that is not a UUID is a missing row. The loader of `POST /v1/refunds` (the sale of
// `body.sale_id`) is `SaleAccess`'s.

export const REFUND_ROUTES = [routeKey('GET', '/v1/refunds/:id')];

@Injectable()
export class RefundAccess {
  constructor(
    private readonly prisma: PrismaService,
    private readonly refunds: RefundsRepository,
  ) {}

  register(targets: TargetResolvers): void {
    targets.register(REFUND_ROUTES, (id) => this.target(id));
  }

  /** The refund's branch, or null when there is no such refund. */
  async target(id: string): Promise<LoadedTarget | null> {
    if (!isUuid(id)) return null;
    const branchId = await this.refunds.branchOf(this.prisma, id);
    return branchId === null ? null : { branch_ids: [branchId] };
  }
}
