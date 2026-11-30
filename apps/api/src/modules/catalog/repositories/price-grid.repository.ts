import { Injectable } from '@nestjs/common';
import { LocationType, businessDateOf } from '@point/shared';

import { Prisma } from '../../../generated/prisma/client.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';
import type { PriceRow } from '../price-quote/resolve-price.js';

// The price rows of a grid (add-service-prices design D1 · P2.PRC.01 / 03): the `catalog` module owns
// `service_prices`; this repository reads them. The grid writes come with the writer.

/** One stored row for the history of a cell, withdrawn (archived) rows included. */
export interface PriceHistoryRow {
  readonly id: string;
  readonly branch_id: string;
  readonly service_variant_id: string | null;
  readonly location_type: number;
  readonly employee_id: string | null;
  readonly price_amount: bigint;
  readonly duration_minutes: number | null;
  readonly effective_from: Date;
  readonly effective_to: Date | null;
  readonly created_at: Date;
  readonly archived_at: Date | null;
}

export interface PriceHistoryFilter {
  readonly service_id: string;
  readonly branch_id: string;
  readonly location_type: number;
  readonly service_variant_id?: string;
  readonly employee_id?: string;
  readonly after?: string;
  readonly take: number;
}

const date = (value: Date): string => businessDateOf(value);

@Injectable()
export class PriceGridRepository {
  /** True when a service of this id exists, archived or not. */
  async serviceExists(db: Tx, serviceId: string): Promise<boolean> {
    return (
      (await db.services.findUnique({ where: { id: serviceId }, select: { id: true } })) !== null
    );
  }

  /**
   * The non-archived rows of the service at the branch for a location: BRANCH rows for the Shop grid, BRANCH
   * and HOME rows for the Home grid (the Home grid inherits the shop price). Every row of the grid, past ones
   * included — the grid is small, and the safety ceiling fails loudly if it ever is not.
   */
  async rows(
    db: Tx,
    key: { service_id: string; branch_id: string; location_type: number },
  ): Promise<PriceRow[]> {
    const locations =
      key.location_type === LocationType.HOME
        ? [LocationType.BRANCH, LocationType.HOME]
        : [LocationType.BRANCH];
    const rows = await db.service_prices.findMany({
      where: {
        service_id: key.service_id,
        branch_id: key.branch_id,
        location_type: { in: locations },
        archived_at: null,
      },
      select: {
        id: true,
        service_variant_id: true,
        location_type: true,
        employee_id: true,
        price_amount: true,
        duration_minutes: true,
        effective_from: true,
        effective_to: true,
      },
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'price grid').map((row) => ({
      ...row,
      effective_from: date(row.effective_from),
      effective_to: row.effective_to === null ? null : date(row.effective_to),
    }));
  }

  /**
   * One page of the history, newest first by `effective_from`, then `created_at`, then id (P2.PRC.03 ·
   * Recorded reading 12): keyset after the row `after` — a row comparison, so the microseconds of
   * `created_at` stay exact. `take` rows are read; the caller asks for the page size + 1.
   */
  history(db: Tx, filter: PriceHistoryFilter): Promise<PriceHistoryRow[]> {
    const variant =
      filter.service_variant_id === undefined
        ? Prisma.empty
        : Prisma.sql`AND p.service_variant_id = ${filter.service_variant_id}::uuid`;
    const employee =
      filter.employee_id === undefined
        ? Prisma.empty
        : Prisma.sql`AND p.employee_id = ${filter.employee_id}::uuid`;
    const after =
      filter.after === undefined
        ? Prisma.empty
        : Prisma.sql`AND (p.effective_from, p.created_at, p.id) <
            (SELECT c.effective_from, c.created_at, c.id FROM service_prices c WHERE c.id = ${filter.after}::uuid)`;
    return db.$queryRaw<PriceHistoryRow[]>`
      SELECT p.id, p.branch_id, p.service_variant_id, p.location_type, p.employee_id, p.price_amount,
             p.duration_minutes, p.effective_from, p.effective_to, p.created_at, p.archived_at
      FROM service_prices p
      WHERE p.service_id = ${filter.service_id}::uuid AND p.branch_id = ${filter.branch_id}::uuid
        AND p.location_type = ${filter.location_type}
        ${variant} ${employee} ${after}
      ORDER BY p.effective_from DESC, p.created_at DESC, p.id DESC
      LIMIT ${filter.take}`;
  }
}
