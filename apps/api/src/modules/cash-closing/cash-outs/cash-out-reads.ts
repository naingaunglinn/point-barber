import { Injectable } from '@nestjs/common';
import {
  CashOutAccountingType,
  type CashOut,
  type CashOutListItem,
  type CashOutListQuery,
  type CursorPage,
  ErrorCode,
  type Mmk,
  type ToBeReturned,
  type ToBeReturnedQuery,
  moneyFromWire,
  moneyToWire,
  sumMoney,
} from '@point/shared';

import { reaches } from '../../../common/access/grant-set.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { decodeCursor, encodeCursor } from '../../../common/http/cursor.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { DisplayNames } from '../../people/index.js';
import { CashOutsRepository, statePredicate } from '../repositories/cash-outs.repository.js';
import { CashOutPresenter, holdsPrivateCode } from './cash-out-presenter.js';

// The reads of a cash out (design D2 · D12 · P7.CSO.01, .02, .04). The access rule is a handler policy named
// `cashout.read` (design D2, reading 25): `cashout.view⁺` filters by the branches of the module, `mine` (or one
// id) opens the self rule. Every list asks for `limit + 1` rows and nests its joins from one batched read each.

interface Caller {
  readonly userId: string;
  readonly employeeId: string | null;
  readonly holds: boolean;
}

function caller(): Caller {
  const ctx = RequestContext.current();
  if (ctx?.user_id === undefined || ctx.grants === undefined) {
    throw new Error('no signed-in caller in the request context');
  }
  return {
    userId: ctx.user_id,
    employeeId: ctx.employee_id ?? null,
    holds: ctx.grants.anyOf('cashout'),
  };
}

const forbidden = (required: string): ProblemException =>
  new ProblemException(ErrorCode.FORBIDDEN, 403, { context: { required } });

@Injectable()
export class CashOutReads {
  constructor(
    private readonly repository: CashOutsRepository,
    private readonly presenter: CashOutPresenter,
    private readonly names: DisplayNames,
  ) {}

  /**
   * The rows the caller may read: the branches of `cashout.*`, or with `mine` the rows they recorded, took or were
   * paid as an advance. `null` = nothing can match (a branch filter outside the scope: an empty page, no query).
   * No code and no `mine`: 403 `forbidden` naming `cashout.view` (P7.CSO.01).
   */
  private audience(
    who: Caller,
    mine: boolean,
    mineFilter: Prisma.cash_outsWhereInput,
    branchIds: readonly string[] | undefined,
  ): Prisma.cash_outsWhereInput | null {
    if (!mine && !who.holds) throw forbidden('cashout.view');
    const parts: Prisma.cash_outsWhereInput[] = [];
    let wanted = branchIds;
    if (mine) {
      parts.push(mineFilter);
    } else {
      const scope = RequestContext.current()?.grants?.branchesOfModule('cashout');
      if (scope === undefined) throw new Error('no grants in the request context');
      if (!scope.all) {
        wanted = (wanted ?? [...scope.branchIds]).filter((id) => scope.branchIds.has(id));
        if (wanted.length === 0) return null;
      }
    }
    if (wanted !== undefined) parts.push({ branch_id: { in: [...wanted] } });
    return { AND: parts };
  }

  /** P7.CSO.01 — the page, newest first. */
  async list(db: Tx, query: CashOutListQuery): Promise<CursorPage<CashOutListItem>> {
    const who = caller();
    const grants = RequestContext.current()?.grants;
    const privateCode = holdsPrivateCode(grants);
    if (query.employee_id !== undefined && !privateCode) throw forbidden('payroll.view');

    const mine: Prisma.cash_outsWhereInput = {
      OR: [
        { recorded_by_user_id: who.userId },
        { taken_by_user_id: who.userId },
        ...(who.employeeId === null ? [] : [{ employee_id: who.employeeId }]),
      ],
    };
    const scope = this.audience(who, query.mine === true, mine, query.branch_id);
    if (scope === null) return { items: [], next_cursor: null, total: null };

    const filters: Prisma.cash_outsWhereInput[] = [scope];
    if (query.from !== undefined) {
      filters.push({ business_date: { gte: new Date(`${query.from}T00:00:00Z`) } });
    }
    if (query.to !== undefined) {
      filters.push({ business_date: { lte: new Date(`${query.to}T00:00:00Z`) } });
    }
    if (query.accounting_type !== undefined) {
      filters.push({ accounting_type: { in: [...query.accounting_type] } });
    }
    if (query.reason_id !== undefined) filters.push({ reason_id: query.reason_id });
    if (query.employee_id !== undefined) filters.push({ employee_id: query.employee_id });
    if (query.state !== undefined) filters.push({ OR: query.state.map(statePredicate) });
    if (query.q !== undefined) filters.push(await this.search(db, query.q, who, privateCode));

    const after = query.cursor === undefined ? null : await this.position(db, query.cursor);
    const rows = await this.repository.page(db, { AND: filters }, after, query.limit);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: await this.presenter.presentList(db, page),
      next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last.id) : null,
      total: null,
    };
  }

  /** `q`: the note and the taker's name; a hidden advance's note never matches (design D12). */
  private async search(
    db: Tx,
    q: string,
    who: Caller,
    privateCode: boolean,
  ): Promise<Prisma.cash_outsWhereInput> {
    const matches = { contains: q, mode: 'insensitive' as const };
    const takers = await this.names.userIdsMatching(q, READ_ROW_CEILING);
    const noteVisible: Prisma.cash_outsWhereInput = privateCode
      ? {}
      : {
          OR: [
            { accounting_type: { not: CashOutAccountingType.EMPLOYEE_BALANCE } },
            ...(who.employeeId === null ? [] : [{ employee_id: who.employeeId }]),
          ],
        };
    return {
      OR: [
        { AND: [{ note: matches }, noteVisible] },
        { taken_by_name: matches },
        ...(takers.length === 0 ? [] : [{ taken_by_user_id: { in: takers } }]),
      ],
    };
  }

  private async position(db: Tx, cursor: string) {
    const row = await this.repository.byId(db, decodeCursor(cursor));
    if (row === null) {
      throw new ProblemException(ErrorCode.VALIDATION, 400, {
        errors: [{ field: 'cursor', code: 'invalid_type' }],
      });
    }
    return { occurred_at: row.occurred_at, id: row.id };
  }

  /** P7.CSO.04 — one cash out: the branch scope of `cashout.*`, or its recorder, taker or advance employee; else 404. */
  async get(db: Tx, id: string): Promise<CashOut> {
    const who = caller();
    const row = isUuid(id) ? await this.repository.byId(db, id) : null;
    if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    const grants = RequestContext.current()?.grants;
    const inScope =
      who.holds &&
      grants !== undefined &&
      reaches(grants.branchesOfModule('cashout'), row.branch_id);
    const own =
      row.recorded_by_user_id === who.userId ||
      row.taken_by_user_id === who.userId ||
      (row.employee_id !== null && row.employee_id === who.employeeId);
    if (!inScope && !own) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return this.presenter.present(db, row);
  }

  /** P7.CSO.02 — the owed must-return cash outs, oldest first, with a ceiling instead of paging. */
  async toBeReturned(db: Tx, query: ToBeReturnedQuery): Promise<ToBeReturned> {
    const who = caller();
    const mine: Prisma.cash_outsWhereInput = { taken_by_user_id: who.userId };
    const scope = this.audience(who, query.mine === true, mine, query.branch_id);
    if (scope === null) return empty();
    const owed: Prisma.cash_outsWhereInput = {
      accounting_type: CashOutAccountingType.MUST_RETURN,
      cancelled_at: null,
      settled_at: null,
      ...(query.taken_by_user_id === undefined ? {} : { taken_by_user_id: query.taken_by_user_id }),
    };
    const rows = assertWithinCeiling(
      await this.repository.oldestFirst(db, { AND: [scope, owed] }, READ_ROW_CEILING + 1),
      'GET /v1/cash-outs/to-be-returned',
    );
    const items = await this.presenter.presentMany(db, rows);
    const open = items.filter((item) => moneyFromWire(item.outstanding_amount) > 0n);
    return {
      items: open,
      totals: {
        outstanding_amount: moneyToWire(
          sumMoney(open.map((item) => moneyFromWire(item.outstanding_amount) as Mmk)),
        ),
        count: open.length,
      },
    };
  }
}

const empty = (): ToBeReturned => ({
  items: [],
  totals: { outstanding_amount: moneyToWire(0n as Mmk), count: 0 },
});
