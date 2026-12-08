import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The code of a branch (Part 1 — the people module owns branches): the prefix of every receipt
// number (D-PAY-06).
@Injectable()
export class BranchCodesRepository {
  async codeOf(db: Tx, branchId: string): Promise<string | null> {
    const row = await db.branches.findUnique({ where: { id: branchId }, select: { code: true } });
    return row?.code ?? null;
  }

  /** The id and code of each of `ids` that is a branch; bounded by the ids asked for. */
  async codesOf(db: Tx, ids: readonly string[]): Promise<{ id: string; code: string }[]> {
    return db.branches.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, code: true },
      take: ids.length,
    });
  }

  /** The ids among `ids` that are branches; bounded by the ids asked for. */
  async existing(db: Tx, ids: readonly string[]): Promise<string[]> {
    const rows = await db.branches.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true },
      take: ids.length,
    });
    return rows.map((row) => row.id);
  }

  /** The id of every branch, by code — what a company-wide catalogue event reaches (Part 2 §13). */
  async allIds(db: Tx): Promise<string[]> {
    const rows = await db.branches.findMany({ orderBy: { code: 'asc' }, select: { id: true } });
    return rows.map((row) => row.id);
  }
}
