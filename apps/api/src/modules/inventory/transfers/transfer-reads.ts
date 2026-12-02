import { Injectable } from '@nestjs/common';
import {
  type CursorPage,
  ErrorCode,
  type MyTransfersQuery,
  type StockTransfer,
  type TransferListItem,
  type TransferListQuery,
} from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import type { GrantSet } from '../../../common/access/grant-set.js';
import type { ReadScope } from '../../../common/access/read-scope.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { TransfersRepository } from '../repositories/transfers.repository.js';
import { TransferDtos } from './transfer-dtos.js';

// The transfer reads P6.TRF.01 / 02 / 04 (add-stock-transfers design D8 · P6-RULE-01). Access was decided by the
// guard. The one read is built here because every write answers with the same shape. The two lists (tasks 4.1 – 4.4)
// and the send and receive routes (tasks 3.2 / 3.4) are declared with their access decorators now, so their reach is
// tested once (task 1.6), and throw until their part lands.

export const notBuilt = (task: string): never => {
  throw new Error(`not built yet: add-stock-transfers task ${task}`);
};

@Injectable()
export class TransferReads {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: TransfersRepository,
    private readonly dtos: TransferDtos,
  ) {}

  /** P6.TRF.01 — task 4.2. */
  list(_query: TransferListQuery, _scope: ReadScope): Promise<CursorPage<TransferListItem>> {
    return notBuilt('4.2');
  }

  /** P6.TRF.02 — task 4.4. */
  listOwn(_actor: Actor, _query: MyTransfersQuery): Promise<{ items: TransferListItem[] }> {
    return notBuilt('4.4');
  }

  /** P6.TRF.04 */
  async get(id: string, actor: Actor, grants: GrantSet): Promise<StockTransfer> {
    const row = isUuid(id) ? await this.repository.find(this.prisma, id) : null;
    if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return this.dtos.detail(this.prisma, row, actor, grants);
  }
}
