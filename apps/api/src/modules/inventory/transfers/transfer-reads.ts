import { Injectable } from '@nestjs/common';
import {
  type CursorPage,
  ErrorCode,
  type MyTransfersQuery,
  type StockTransfer,
  StockTransferStatus,
  type TransferListItem,
  type TransferListQuery,
  TransferLimits,
  todayMmt,
} from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import type { GrantSet } from '../../../common/access/grant-set.js';
import type { ReadScope } from '../../../common/access/read-scope.js';
import { Clock } from '../../../common/clock/clock.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { decodeCursor, encodeCursor } from '../../../common/http/cursor.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { TransfersRepository } from '../repositories/transfers.repository.js';
import { TransferDtos } from './transfer-dtos.js';

// The transfer reads P6.TRF.01 / 02 / 04 (add-stock-transfers design D8 · P6-RULE-01 · API-DATA-05 · TR3 / TR4 /
// TR8 ★). Access was decided by the guard: the list filters by the caller's scope, the one read and the receiver's
// own list are open to the named receiver without a code (owner D4).

const DEFAULT_STATUSES = [
  StockTransferStatus.DRAFT,
  StockTransferStatus.SENT,
  StockTransferStatus.RECEIVED,
];

@Injectable()
export class TransferReads {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: TransfersRepository,
    private readonly dtos: TransferDtos,
    private readonly clock: Clock,
  ) {}

  /** P6.TRF.01 — scope, direction, dates of the latest step, flag; keyset on (`created_at`, `id`) newest first. */
  async list(query: TransferListQuery, scope: ReadScope): Promise<CursorPage<TransferListItem>> {
    const { rows, total } = await this.repository.page(this.prisma, {
      scope,
      statuses: query.status ?? DEFAULT_STATUSES,
      branch_id: query.branch_id,
      direction: query.direction,
      from: query.from,
      to: query.to,
      flag: query.flag,
      after: query.cursor === undefined ? undefined : decodeCursor(query.cursor),
      limit: query.limit,
    });
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: await this.dtos.listItems(page),
      next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last.id) : null,
      total,
    };
  }

  /** P6.TRF.02 — the transfers the caller may receive, at most 200, newest sent first (TR3 ★). */
  async listOwn(actor: Actor, query: MyTransfersQuery): Promise<{ items: TransferListItem[] }> {
    const rows = await this.repository.own(
      this.prisma,
      { employee_id: actor.employee_id, today: todayMmt(this.clock.now()) },
      query.status ?? [StockTransferStatus.SENT],
      TransferLimits.MY_TRANSFERS_MAX,
    );
    return { items: await this.dtos.listItems(rows) };
  }

  /** P6.TRF.04 */
  async get(id: string, actor: Actor, grants: GrantSet): Promise<StockTransfer> {
    const row = isUuid(id) ? await this.repository.find(this.prisma, id) : null;
    if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return this.dtos.detail(this.prisma, row, actor, grants);
  }
}
