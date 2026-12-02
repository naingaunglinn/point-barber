import { randomUUID } from 'node:crypto';

import { StockCountStatus } from '@point/shared';

import type { PrismaService } from '../../src/common/database/prisma.service.js';

// add-stock-counts — the helpers of the count tests (design D3 · D15 · "Scenario rows"). The people, the client and
// the scenario clock are those of builders/transfers.ts; this file adds what a count test needs on top: the
// counted-nothing check of a refusal and a direct cancel that frees the branch for the next scenario. Test data only.

export {
  NOW,
  branches,
  products,
  signInPeople,
  transferClient as countClient,
} from './transfers.js';
export type { Callers, TransferClient as CountClient } from './transfers.js';

/** What a refusal must leave untouched: counts, lines, movements, levels and audit rows. */
export async function written(prisma: PrismaService) {
  return {
    counts: await prisma.stock_counts.count(),
    items: await prisma.stock_count_items.count(),
    movements: await prisma.stock_movements.count(),
    audit: await prisma.audit_events.count(),
    quantities: (
      await prisma.branch_stock_levels.findMany({ select: { id: true, quantity_on_hand: true } })
    )
      .map((row) => `${row.id}:${row.quantity_on_hand}`)
      .sort(),
  };
}

/**
 * Cancels the count in progress at the branch with SQL, as a row the API would leave (`stock_counts_status_fields_chk`:
 * a CANCELLED count has `cancelled_at`), so the next scenario can start one. The lines stay (D-DAT-05).
 */
export async function cancelDirect(
  prisma: PrismaService,
  branchId: string,
  at: Date,
): Promise<void> {
  await prisma.stock_counts.updateMany({
    where: { branch_id: branchId, status: StockCountStatus.IN_PROGRESS },
    data: { status: StockCountStatus.CANCELLED, cancelled_at: at, updated_at: at },
  });
}

/** A syntactically valid id no row has. */
export const unknownId = (): string => randomUUID();
