import { Injectable } from '@nestjs/common';
import { CashOutAccountingType, CashOutState } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { Prisma, cash_outs } from '../../../generated/prisma/client.js';

/** The `where` filter of a cashout read, built by the read services. */
export type CashOutFilter = Prisma.cash_outsWhereInput;

// Table `cash_outs` (D-FIN-07), written only by `cash-closing` (ADR-001 rule 1 · design D1 · D3 · D12). Every
// write runs inside the caller's `TransactionRunner.run`; the row locks follow the order of design D4.

export type CashOutRow = cash_outs;

export interface NewCashOut {
  readonly id: string;
  readonly client_request_id: string;
  readonly branch_id: string;
  readonly reason_id: string;
  readonly accounting_type: number;
  readonly amount: bigint;
  readonly note: string | null;
  readonly taken_by_user_id: string | null;
  readonly taken_by_name: string | null;
  readonly expected_return_date: Date | null;
  readonly employee_id: string | null;
  readonly occurred_at: Date;
  readonly business_date: Date;
  readonly recorded_by_user_id: string;
  readonly created_at: Date;
}

/** The `state` values as SQL predicates (design D12); they are exclusive and together cover every row. */
export function statePredicate(state: CashOutState): Prisma.cash_outsWhereInput {
  const mustReturn = { accounting_type: CashOutAccountingType.MUST_RETURN, cancelled_at: null };
  switch (state) {
    case CashOutState.DONE:
      return { accounting_type: { not: CashOutAccountingType.MUST_RETURN }, cancelled_at: null };
    case CashOutState.OUTSTANDING:
      return { ...mustReturn, settled_at: null, converted_expense_at: null };
    case CashOutState.CHARGED_TO_EXPENSE:
      return { ...mustReturn, settled_at: null, converted_expense_at: { not: null } };
    case CashOutState.RETURNED:
      return { ...mustReturn, settled_at: { not: null } };
    case CashOutState.CANCELLED:
      return { cancelled_at: { not: null } };
  }
}

/** The keyset position of a page: the last row of the previous one (order `occurred_at desc, id desc`). */
export interface CashOutCursor {
  readonly occurred_at: Date;
  readonly id: string;
}

@Injectable()
export class CashOutsRepository {
  insert(tx: Tx, row: NewCashOut): Promise<CashOutRow> {
    return tx.cash_outs.create({ data: row });
  }

  /** The edit of a cash out (`cash_outs` has no `updated_at`): the members given, nothing else. */
  update(
    tx: Tx,
    id: string,
    data: Pick<
      Prisma.cash_outsUncheckedUpdateInput,
      | 'amount'
      | 'note'
      | 'occurred_at'
      | 'business_date'
      | 'reason_id'
      | 'taken_by_user_id'
      | 'taken_by_name'
      | 'expected_return_date'
      | 'settled_at'
      | 'converted_expense_at'
    >,
  ): Promise<CashOutRow> {
    return tx.cash_outs.update({ where: { id }, data });
  }

  /** The cancel columns together (`cash_outs_cancel_chk`: all or none). */
  cancel(
    tx: Tx,
    id: string,
    by: { readonly user_id: string; readonly reason: string; readonly at: Date },
  ): Promise<CashOutRow> {
    return tx.cash_outs.update({
      where: { id },
      data: { cancelled_at: by.at, cancelled_by_user_id: by.user_id, cancel_reason: by.reason },
    });
  }

  byId(db: Tx, id: string): Promise<CashOutRow | null> {
    return db.cash_outs.findUnique({ where: { id } });
  }

  byClientRequestId(db: Tx, key: string): Promise<CashOutRow | null> {
    return db.cash_outs.findUnique({ where: { client_request_id: key } });
  }

  /** The row locked `FOR UPDATE` until commit and read again; null when none. */
  async lockForUpdate(tx: Tx, id: string): Promise<CashOutRow | null> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM cash_outs WHERE id = ${id}::uuid FOR UPDATE`;
    return locked.length === 0 ? null : this.byId(tx, id);
  }

  /** The row locked `FOR SHARE` until commit and read again; null when none. */
  async lockForShare(tx: Tx, id: string): Promise<CashOutRow | null> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM cash_outs WHERE id = ${id}::uuid FOR SHARE`;
    return locked.length === 0 ? null : this.byId(tx, id);
  }

  /** Date and amount of several cash outs in one statement (the port `CashOutDates` — a cancelled row too). */
  origins(db: Tx, ids: readonly string[]) {
    return db.cash_outs.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, business_date: true, amount: true },
    });
  }

  /** The rows of a filter, oldest first, at most `take` (the "to be returned" read, with its ceiling). */
  oldestFirst(db: Tx, filter: Prisma.cash_outsWhereInput, take: number): Promise<CashOutRow[]> {
    return db.cash_outs.findMany({
      where: filter,
      orderBy: [{ occurred_at: 'asc' }, { id: 'asc' }],
      take,
    });
  }

  /**
   * One page of the month-end candidates (type 4, not cancelled, not converted, dated before `monthStart`), ordered
   * by `business_date, id` after `after` (design D9). The outstanding at month end is judged by the caller.
   */
  mustReturnCandidates(
    db: Tx,
    monthStart: Date,
    after: { readonly business_date: Date; readonly id: string } | null,
    take: number,
  ): Promise<CashOutRow[]> {
    const position: Prisma.cash_outsWhereInput =
      after === null
        ? {}
        : {
            OR: [
              { business_date: { gt: after.business_date } },
              { business_date: after.business_date, id: { gt: after.id } },
            ],
          };
    return db.cash_outs.findMany({
      where: {
        AND: [
          {
            accounting_type: CashOutAccountingType.MUST_RETURN,
            cancelled_at: null,
            converted_expense_at: null,
            business_date: { lt: monthStart },
          },
          position,
        ],
      },
      orderBy: [{ business_date: 'asc' }, { id: 'asc' }],
      take,
    });
  }

  /** `Σ amount` and the count of the day's cash outs that are not cancelled: one aggregate (P7-RULE-04). */
  async dayFigures(
    db: Tx,
    branchId: string,
    businessDate: Date,
  ): Promise<{ readonly amount: bigint; readonly count: number }> {
    const sum = await db.cash_outs.aggregate({
      where: { branch_id: branchId, business_date: businessDate, cancelled_at: null },
      _sum: { amount: true },
      _count: { _all: true },
    });
    return { amount: sum._sum.amount ?? 0n, count: sum._count._all };
  }

  /** The day's cash outs that are not cancelled, in the order of the list, at most `take`. */
  dayRows(db: Tx, branchId: string, businessDate: Date, take: number): Promise<CashOutRow[]> {
    return db.cash_outs.findMany({
      where: { branch_id: branchId, business_date: businessDate, cancelled_at: null },
      orderBy: [{ occurred_at: 'asc' }, { id: 'asc' }],
      take,
    });
  }

  /** One page of rows, newest first, `limit + 1` read so the caller knows whether another page follows. */
  page(
    db: Tx,
    filter: Prisma.cash_outsWhereInput,
    after: CashOutCursor | null,
    limit: number,
  ): Promise<CashOutRow[]> {
    const position: Prisma.cash_outsWhereInput =
      after === null
        ? {}
        : {
            OR: [
              { occurred_at: { lt: after.occurred_at } },
              { occurred_at: after.occurred_at, id: { lt: after.id } },
            ],
          };
    return db.cash_outs.findMany({
      where: { AND: [filter, position] },
      orderBy: [{ occurred_at: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
  }
}
