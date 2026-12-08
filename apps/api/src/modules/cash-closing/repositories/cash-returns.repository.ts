import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { Prisma, cash_returns } from '../../../generated/prisma/client.js';

/** The `where` filter of a cashreturn read, built by the read services. */
export type CashReturnFilter = Prisma.cash_returnsWhereInput;

// Table `cash_returns` (D-FIN-09), written only by `cash-closing` (ADR-001 rule 1 · design D1 · D3).

export type CashReturnRow = cash_returns;

@Injectable()
export class CashReturnsRepository {
  insert(
    tx: Tx,
    row: Omit<CashReturnRow, 'cancelled_at' | 'cancelled_by_user_id' | 'cancel_reason'>,
  ): Promise<CashReturnRow> {
    return tx.cash_returns.create({ data: row });
  }

  /** The cancel columns together (`cash_returns_cancel_chk`: all or none). */
  cancel(
    tx: Tx,
    id: string,
    by: { readonly user_id: string; readonly reason: string; readonly at: Date },
  ): Promise<CashReturnRow> {
    return tx.cash_returns.update({
      where: { id },
      data: { cancelled_at: by.at, cancelled_by_user_id: by.user_id, cancel_reason: by.reason },
    });
  }

  byId(db: Tx, id: string): Promise<CashReturnRow | null> {
    return db.cash_returns.findUnique({ where: { id } });
  }

  byClientRequestId(db: Tx, key: string): Promise<CashReturnRow | null> {
    return db.cash_returns.findUnique({ where: { client_request_id: key } });
  }

  /** The row locked `FOR UPDATE` until commit and read again; null when none. */
  async lockForUpdate(tx: Tx, id: string): Promise<CashReturnRow | null> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM cash_returns WHERE id = ${id}::uuid FOR UPDATE`;
    return locked.length === 0 ? null : this.byId(tx, id);
  }

  /** One page of returns, latest first (`returned_at desc, id desc`), `limit + 1` read (design D12). */
  page(
    db: Tx,
    filter: Prisma.cash_returnsWhereInput,
    after: { readonly returned_at: Date; readonly id: string } | null,
    limit: number,
  ): Promise<CashReturnRow[]> {
    const position: Prisma.cash_returnsWhereInput =
      after === null
        ? {}
        : {
            OR: [
              { returned_at: { lt: after.returned_at } },
              { returned_at: after.returned_at, id: { lt: after.id } },
            ],
          };
    return db.cash_returns.findMany({
      where: { AND: [filter, position] },
      orderBy: [{ returned_at: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
  }

  /** `Σ amount` and the count of the returns that entered the branch's drawer on the day, not cancelled (one aggregate). */
  async dayFigures(
    db: Tx,
    branchId: string,
    businessDate: Date,
  ): Promise<{ readonly amount: bigint; readonly count: number }> {
    const sum = await db.cash_returns.aggregate({
      where: { branch_id: branchId, business_date: businessDate, cancelled_at: null },
      _sum: { amount: true },
      _count: { _all: true },
    });
    return { amount: sum._sum.amount ?? 0n, count: sum._count._all };
  }

  /** The day's returns of the returning branch that are not cancelled, oldest first, at most `take`. */
  dayRows(db: Tx, branchId: string, businessDate: Date, take: number): Promise<CashReturnRow[]> {
    return db.cash_returns.findMany({
      where: { branch_id: branchId, business_date: businessDate, cancelled_at: null },
      orderBy: [{ returned_at: 'asc' }, { id: 'asc' }],
      take,
    });
  }

  /** The returns that are not cancelled, of several cash outs, in one statement (oldest first). */
  liveReturns(db: Tx, cashOutIds: readonly string[]): Promise<CashReturnRow[]> {
    return db.cash_returns.findMany({
      where: { cash_out_id: { in: [...cashOutIds] }, cancelled_at: null },
      orderBy: [{ returned_at: 'asc' }, { id: 'asc' }],
    });
  }

  /** `Σ amount` of the returns that are not cancelled, per cash out, in one statement (0 for a cash out with none). */
  async sumActiveReturns(
    db: Tx,
    cashOutIds: readonly string[],
  ): Promise<ReadonlyMap<string, bigint>> {
    const groups = await db.cash_returns.groupBy({
      by: ['cash_out_id'],
      where: { cash_out_id: { in: [...cashOutIds] }, cancelled_at: null },
      _sum: { amount: true },
    });
    const sums = new Map<string, bigint>(cashOutIds.map((id) => [id, 0n]));
    for (const group of groups) sums.set(group.cash_out_id, group._sum.amount ?? 0n);
    return sums;
  }
}
