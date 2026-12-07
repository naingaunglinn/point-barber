import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';

// `PriceRows.closeAsOfToday` (add-service-catalogue design D6 · P2-RULE-04 #5 · D-SVC-08 · D-PLT-15): when a service
// is archived (every branch) or set not sold at a branch (that branch), its price rows end as of today in the same
// transaction. The rows are locked in `id` order first (design D4), then two statements run:
//   1. a row that starts today or later gets `archived_at` — an `effective_to` of yesterday would break
//      `service_prices_dates_chk`;
//   2. a row that started before today and is open or ends today or later gets `effective_to` = today.
// A row that ended before today stays as it is and no row is deleted. Shrinking a range never overlaps another row,
// so `service_prices_no_overlap` cannot fire. Branch, barber and home rows are treated alike (Recorded reading 10).

export interface ClosedPrices {
  /** The rows that started today or later: archived. */
  readonly archived: readonly string[];
  /** The rows that were open: now ending today. */
  readonly ended: readonly string[];
}

@Injectable()
export class PriceRows {
  async closeAsOfToday(
    tx: Tx,
    target: { readonly service_id: string; readonly branch_id?: string },
    today: string,
    at: Date,
  ): Promise<ClosedPrices> {
    const branchId = target.branch_id ?? null;
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM service_prices
       WHERE service_id = ${target.service_id}::uuid
         AND (${branchId}::uuid IS NULL OR branch_id = ${branchId}::uuid)
         AND archived_at IS NULL
       ORDER BY id FOR UPDATE
       LIMIT ${READ_ROW_CEILING + 1}`;
    assertWithinCeiling(locked, 'PriceRows.closeAsOfToday');
    if (locked.length === 0) return { archived: [], ended: [] };
    const ids = locked.map((row) => row.id);
    const archived = await tx.$queryRaw<{ id: string }[]>`
      UPDATE service_prices SET archived_at = ${at}, updated_at = ${at}
       WHERE id = ANY(${ids}::uuid[]) AND effective_from >= ${today}::date
       RETURNING id`;
    const ended = await tx.$queryRaw<{ id: string }[]>`
      UPDATE service_prices SET effective_to = ${today}::date, updated_at = ${at}
       WHERE id = ANY(${ids}::uuid[]) AND effective_from < ${today}::date
         AND (effective_to IS NULL OR effective_to >= ${today}::date)
         AND (effective_to IS DISTINCT FROM ${today}::date)
       RETURNING id`;
    return {
      archived: archived.map((row) => row.id).sort(),
      ended: ended.map((row) => row.id).sort(),
    };
  }
}
