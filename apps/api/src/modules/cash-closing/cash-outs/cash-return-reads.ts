import { Injectable } from '@nestjs/common';
import {
  type CashReturn,
  type CashReturnListQuery,
  type CursorPage,
  ErrorCode,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { decodeCursor, encodeCursor } from '../../../common/http/cursor.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { CashReturnsRepository } from '../repositories/cash-returns.repository.js';
import { CashOutPresenter } from './cash-out-presenter.js';

// P7.CRT.01 (design D2 · D12): the returns of the returning drawers in the caller's `cashout.*` scope,
// latest first, cursor-paged like the cash-out list.

@Injectable()
export class CashReturnReads {
  constructor(
    private readonly repository: CashReturnsRepository,
    private readonly presenter: CashOutPresenter,
  ) {}

  async list(db: Tx, query: CashReturnListQuery): Promise<CursorPage<CashReturn>> {
    const scope = RequestContext.current()?.grants?.branchesOfModule('cashout');
    if (scope === undefined) throw new Error('no grants in the request context');
    let branches = query.branch_id;
    if (!scope.all) {
      branches = (branches ?? [...scope.branchIds]).filter((id) => scope.branchIds.has(id));
      if (branches.length === 0) return { items: [], next_cursor: null, total: null };
    }
    const filters: Prisma.cash_returnsWhereInput[] = [];
    if (branches !== undefined) filters.push({ branch_id: { in: [...branches] } });
    if (query.from !== undefined) {
      filters.push({ business_date: { gte: new Date(`${query.from}T00:00:00Z`) } });
    }
    if (query.to !== undefined) {
      filters.push({ business_date: { lte: new Date(`${query.to}T00:00:00Z`) } });
    }
    if (query.cash_out_id !== undefined) filters.push({ cash_out_id: query.cash_out_id });
    if (!query.include_cancelled) filters.push({ cancelled_at: null });

    let after: { returned_at: Date; id: string } | null = null;
    if (query.cursor !== undefined) {
      const row = await this.repository.byId(db, decodeCursor(query.cursor));
      if (row === null) {
        throw new ProblemException(ErrorCode.VALIDATION, 400, {
          errors: [{ field: 'cursor', code: 'invalid_type' }],
        });
      }
      after = { returned_at: row.returned_at, id: row.id };
    }
    const rows = await this.repository.page(db, { AND: filters }, after, query.limit);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: await this.presenter.presentReturns(db, page),
      next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last.id) : null,
      total: null,
    };
  }
}
