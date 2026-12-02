import { Injectable } from '@nestjs/common';
import { ErrorCode } from '@point/shared';

import type { GrantSet } from '../../../common/access/grant-set.js';
import { type LoadedTarget, TargetResolvers, routeKey } from '../../../common/access/resolvers.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { branchIdsOf } from './purchase-rules.js';

// The access of the purchase routes (add-purchases design D2 · P6-RULE-01 · API-PERM-02): one loader per route key
// that answers the stored lines' distinct branches — `match: 'any'` for the read (a purchase is read when any
// line's branch is in scope), `'all'` for every write (every line's branch must be covered). The guard runs
// before the pipes, so an id that is not a UUID is a missing row (404). Part 6 asks for "every old and new line
// branch" on the line replace; one decorator carries one path, so the handler adds the new lines' branches with
// `assertCovers` before the lock (nothing written).

const READ = [routeKey('GET', '/v1/purchases/:id')];
const WRITE = [
  routeKey('PATCH', '/v1/purchases/:id'),
  routeKey('PUT', '/v1/purchases/:id/items'),
  routeKey('POST', '/v1/purchases/:id/request-post'),
  routeKey('POST', '/v1/purchases/:id/post'),
  routeKey('POST', '/v1/purchases/:id/cancel'),
];

@Injectable()
export class PurchaseAccess {
  constructor(private readonly prisma: PrismaService) {}

  register(targets: TargetResolvers): void {
    targets.register(READ, (id) => this.target(id, 'any'));
    targets.register(WRITE, (id) => this.target(id, 'all'));
  }

  /** `decide()` on the request's grants, as the guard does: the code must cover every branch, else 403 `out_of_scope`. */
  assertCovers(grants: GrantSet, code: string, branchIds: readonly string[]): void {
    if (!branchIds.every((branchId) => grants.covers(code, branchId))) {
      throw new ProblemException(ErrorCode.OUT_OF_SCOPE, 403);
    }
  }

  /** The distinct branches of the purchase's stored lines, or null when there is no such purchase. */
  private async target(id: string, match: 'all' | 'any'): Promise<LoadedTarget | null> {
    if (!isUuid(id)) return null;
    const lines = await this.prisma.purchase_items.findMany({
      where: { purchase_id: id },
      select: { branch_id: true },
    });
    if (lines.length === 0 && (await this.prisma.purchases.count({ where: { id } })) === 0) {
      return null;
    }
    return { branch_ids: branchIdsOf(lines), match };
  }
}
