import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { PrismaService } from '../../../common/database/prisma.service.js';

// Reads of `stock_movements` (add-stock-levels-usage design D7): the branch of one movement for the
// access guard's loader; the page, balance and reference reads join it in part A4.
@Injectable()
export class StockMovementsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The branch of the movement, or null when there is none. */
  async branchOf(
    id: string,
    db: Pick<Tx, 'stock_movements'> = this.prisma,
  ): Promise<string | null> {
    const row = await db.stock_movements.findUnique({ where: { id }, select: { branch_id: true } });
    return row?.branch_id ?? null;
  }
}
