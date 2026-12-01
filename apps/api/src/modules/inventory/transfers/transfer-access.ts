import { Injectable } from '@nestjs/common';

import { paramAt } from '../../../common/access/paths.js';
import {
  type LoadedTarget,
  OrSelfResolvers,
  TargetResolvers,
  routeKey,
} from '../../../common/access/resolvers.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { TransfersRepository } from '../repositories/transfers.repository.js';
import { TransferDtos } from './transfer-dtos.js';

// The access of the transfer routes (add-stock-transfers design D2 · P6-RULE-01 · API-PERM-02): one loader per
// route key — both branches with `match: 'any'` for the read, the sending branch for the draft writes, send and
// cancel, the receiving branch for receive — and the named orSelf resolver `transfer.receiver`. The guard runs
// before the pipes, so an id that is not a UUID is a missing row (404).

const KEY = {
  read: [routeKey('GET', '/v1/stock-transfers/:id')],
  sender: [
    routeKey('PATCH', '/v1/stock-transfers/:id'),
    routeKey('PUT', '/v1/stock-transfers/:id/items'),
    routeKey('POST', '/v1/stock-transfers/:id/send'),
    routeKey('POST', '/v1/stock-transfers/:id/cancel'),
  ],
  receiver: [routeKey('POST', '/v1/stock-transfers/:id/receive')],
};

@Injectable()
export class TransferAccess {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: TransfersRepository,
    private readonly dtos: TransferDtos,
  ) {}

  register(targets: TargetResolvers, orSelf: OrSelfResolvers): void {
    targets.register(KEY.read, (id) =>
      this.target(id, (row) => ({
        branch_ids: [row.from_branch_id, row.to_branch_id],
        match: 'any',
      })),
    );
    targets.register(KEY.sender, (id) =>
      this.target(id, (row) => ({ branch_ids: [row.from_branch_id] })),
    );
    targets.register(KEY.receiver, (id) =>
      this.target(id, (row) => ({ branch_ids: [row.to_branch_id] })),
    );
    orSelf.register('transfer.receiver', async (parts, caller) => {
      const id = paramAt(parts, 'id');
      const row =
        id === undefined || !isUuid(id) ? null : await this.repository.find(this.prisma, id);
      return (
        row !== null &&
        caller.employeeId !== '' &&
        (await this.dtos.isReceiver(this.prisma, row, caller.employeeId))
      );
    });
  }

  private async target(
    id: string,
    pick: (row: { from_branch_id: string; to_branch_id: string }) => LoadedTarget,
  ): Promise<LoadedTarget | null> {
    if (!isUuid(id)) return null;
    const row = await this.repository.find(this.prisma, id);
    return row === null ? null : pick(row);
  }
}
