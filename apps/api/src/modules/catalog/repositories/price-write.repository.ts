import { Injectable } from '@nestjs/common';
import { ServiceStatus, businessDateOf } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';
import type { PriceRow } from '../price-quote/resolve-price.js';

// The statements of a price grid write (add-service-prices design D3 · API-IDEM-06 · CG-DB-06 / 07): the lock
// of the service row, then of the grid's price rows in id order; the reads that follow the locks; and the four
// row statements a plan is made of — archive, shorten, update, insert. No statement deletes a row (D-DAT-05).

export interface LockedService {
  readonly id: string;
  readonly pricing_mode: number;
}

export interface GridKey {
  readonly service_id: string;
  readonly branch_id: string;
  readonly location_type: number;
}

const day = (date: string): Date => new Date(`${date}T00:00:00Z`);

@Injectable()
export class PriceWriteRepository {
  /** `SELECT … FOR UPDATE` on the service row — the first lock of every price and option write. */
  async lockService(tx: Tx, serviceId: string): Promise<LockedService | null> {
    const rows = await tx.$queryRaw<LockedService[]>`
      SELECT id, pricing_mode FROM services WHERE id = ${serviceId}::uuid FOR UPDATE`;
    return rows[0] ?? null;
  }

  /** The service has an ACTIVE `branch_services` row at the branch (else 422 `not_sold_here`). */
  async soldAt(tx: Tx, serviceId: string, branchId: string): Promise<boolean> {
    const row = await tx.branch_services.findFirst({
      where: { service_id: serviceId, branch_id: branchId, status: ServiceStatus.ACTIVE },
      select: { id: true },
    });
    return row !== null;
  }

  /** The ids of the service's non-archived variants (an archived variant is not one — owner SP5). */
  async activeVariantIds(tx: Tx, serviceId: string): Promise<Set<string>> {
    const rows = await tx.service_variants.findMany({
      where: { service_id: serviceId, archived_at: null },
      select: { id: true },
      take: READ_ROW_CEILING + 1,
    });
    return new Set(assertWithinCeiling(rows, 'service variants').map((row) => row.id));
  }

  /** Locks the non-archived rows of the grid, in id order (the whole grid, so two writers queue). */
  async lockGrid(tx: Tx, key: GridKey): Promise<void> {
    await tx.$queryRaw`
      SELECT id FROM service_prices
      WHERE branch_id = ${key.branch_id}::uuid AND service_id = ${key.service_id}::uuid
        AND location_type = ${key.location_type} AND archived_at IS NULL
      ORDER BY id FOR UPDATE`;
  }

  /** The non-archived rows of exactly this location — read in a new statement after the locks. */
  async gridRows(tx: Tx, key: GridKey): Promise<PriceRow[]> {
    const rows = await tx.service_prices.findMany({
      where: { ...key, archived_at: null },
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
    return assertWithinCeiling(rows, 'price grid write').map((row) => ({
      ...row,
      effective_from: businessDateOf(row.effective_from),
      effective_to: row.effective_to === null ? null : businessDateOf(row.effective_to),
    }));
  }

  archive(tx: Tx, id: string, at: Date): Promise<unknown> {
    return tx.service_prices.update({ where: { id }, data: { archived_at: at, updated_at: at } });
  }

  setEffectiveTo(tx: Tx, id: string, effectiveTo: string | null, at: Date): Promise<unknown> {
    return tx.service_prices.update({
      where: { id },
      data: { effective_to: effectiveTo === null ? null : day(effectiveTo), updated_at: at },
    });
  }

  update(
    tx: Tx,
    id: string,
    data: { price_amount: bigint; duration_minutes: number | null; effective_to: string | null },
    at: Date,
  ): Promise<unknown> {
    return tx.service_prices.update({
      where: { id },
      data: {
        price_amount: data.price_amount,
        duration_minutes: data.duration_minutes,
        effective_to: data.effective_to === null ? null : day(data.effective_to),
        updated_at: at,
      },
    });
  }

  insert(
    tx: Tx,
    row: {
      id: string;
      key: GridKey;
      service_variant_id: string | null;
      employee_id: string | null;
      price_amount: bigint;
      duration_minutes: number | null;
      effective_from: string;
      effective_to: string | null;
    },
    at: Date,
  ): Promise<unknown> {
    return tx.service_prices.create({
      data: {
        id: row.id,
        branch_id: row.key.branch_id,
        service_id: row.key.service_id,
        location_type: row.key.location_type,
        service_variant_id: row.service_variant_id,
        employee_id: row.employee_id,
        price_amount: row.price_amount,
        duration_minutes: row.duration_minutes,
        effective_from: day(row.effective_from),
        effective_to: row.effective_to === null ? null : day(row.effective_to),
        created_at: at,
        updated_at: at,
      },
    });
  }
}

