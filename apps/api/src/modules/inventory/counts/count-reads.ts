import { Injectable } from '@nestjs/common';
import {
  type CountListQuery,
  type CursorPage,
  ErrorCode,
  type StockCount,
  type StockCountListItem,
} from '@point/shared';

import type { ReadScope } from '../../../common/access/read-scope.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { decodeCursor, encodeCursor } from '../../../common/http/cursor.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { DisplayNames } from '../../people/index.js';
import { StockCountsRepository } from '../repositories/stock-counts.repository.js';
import { CountDto } from './count-dto.js';

// The count reads P6.CNT.01 and P6.CNT.03 (add-stock-counts design D10 · API-DATA-05 · CN3 ★). The guard decided
// who may read (`@CanView('stock')`): the list holds only the branches of the caller's `stock` scope, and one
// count outside it is 404 (API-PERM-03). `CountDto` is the one mapper, so a count in progress is always blind.

@Injectable()
export class CountReads {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: StockCountsRepository,
    private readonly dto: CountDto,
    private readonly names: DisplayNames,
  ) {}

  /** P6.CNT.01 — `started_at` newest first, then id; one query per page (the aggregates ride along). */
  async list(query: CountListQuery, scope: ReadScope): Promise<CursorPage<StockCountListItem>> {
    const filter = {
      scope,
      ...(query.branch_id === undefined ? {} : { branchId: query.branch_id }),
      ...(query.status === undefined ? {} : { statuses: query.status }),
      ...(query.from === undefined ? {} : { from: query.from }),
      ...(query.to === undefined ? {} : { to: query.to }),
      ...(query.cursor === undefined ? {} : { after: decodeCursor(query.cursor) }),
      take: query.limit + 1,
    };
    const [rows, total] = await Promise.all([
      this.repository.page(this.prisma, filter),
      this.repository.total(this.prisma, filter),
    ]);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: await this.dto.listItems(page, await this.names.callerLocale()),
      next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last.id) : null,
      total,
    };
  }

  /** P6.CNT.03 — blind while IN_PROGRESS, full after a post or a cancel. */
  async get(id: string): Promise<StockCount> {
    const row = isUuid(id) ? await this.repository.find(this.prisma, id) : null;
    if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return this.dto.detail(this.prisma, row);
  }
}
