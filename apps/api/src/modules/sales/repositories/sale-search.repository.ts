import { Injectable } from '@nestjs/common';
import {
  type Mmk,
  type SaleSearchHit,
  SaleStatus,
  escapeLike,
  moneyToWire,
  toMmtIso,
} from '@point/shared';
import { z } from 'zod';

import { type ReadScope } from '../../../common/access/read-scope.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { SaleSearchPort } from '../../platform/index.js';

// The sales group of global search (add-global-search D3 · P4-RULE-18 · owner GS4 / GS-D): FINISHED sales
// at the branches of `sale.view` whose receipt number is, or starts with, the text — Latin case ignored,
// `%`, `_` and `\` plain text — newest first. The caller decides who may ask; this reads.

const rowSchema = z.object({
  id: z.uuid(),
  receipt_number: z.string(),
  finished_at: z.date(),
  branch_id: z.uuid(),
  total_amount: z.bigint(),
});

@Injectable()
export class SaleSearchRepository implements SaleSearchPort {
  async find(db: Tx, prefix: string, branches: ReadScope, limit: number): Promise<SaleSearchHit[]> {
    const scope =
      branches === 'all'
        ? Prisma.empty
        : Prisma.sql`AND s.branch_id = ANY(${[...branches]}::uuid[])`;
    const rows = await db.$queryRaw<unknown[]>`
      SELECT s.id, s.receipt_number, s.finished_at, s.branch_id, s.total_amount
      FROM sales s
      WHERE s.status = ${SaleStatus.FINISHED} AND s.receipt_number IS NOT NULL ${scope}
        AND lower(s.receipt_number) LIKE lower(${escapeLike(prefix)}::text) || '%'
      ORDER BY s.finished_at DESC, s.id DESC
      LIMIT ${limit}`;
    return rows.map((row) => {
      const sale = rowSchema.parse(row);
      return {
        id: sale.id,
        receipt_number: sale.receipt_number,
        finished_at: toMmtIso(sale.finished_at),
        branch_id: sale.branch_id,
        total_amount: moneyToWire(sale.total_amount as Mmk),
      };
    });
  }
}
