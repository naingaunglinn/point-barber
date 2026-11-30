import { Injectable } from '@nestjs/common';
import { LocationType, ServiceStatus, businessDateOf } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';

// The tables of the options of a service (Part 2 — the catalog module owns `service_option_groups`,
// `service_option_values`, `service_variants`, `service_variant_values`; `service_prices` is read here and
// closed as of today only, add-option-services design D3 / D4). Locks come first and in one order — the
// service row, then the options rows, the variants, the price rows (API-IDEM-06 · CG-DB-08).

const day = (date: string): Date => new Date(`${date}T00:00:00Z`);
const isoDay = (date: Date): string => businessDateOf(date);

export interface LockedService {
  readonly id: string;
  readonly pricing_mode: number;
  readonly archived_at: Date | null;
}

export interface ValueRow {
  readonly id: string;
  readonly option_group_id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly sort_order: number;
}

export interface GroupRow {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly sort_order: number;
  readonly values: readonly ValueRow[];
}

export interface VariantRow {
  readonly id: string;
  readonly variant_key: string;
  readonly value_ids: readonly string[];
}

/** A price row of an archived variant or a variant-null row, as the closing step reads it. */
export interface OpenPriceRow {
  readonly id: string;
  readonly service_variant_id: string | null;
  readonly branch_id: string;
  readonly location_type: number;
  readonly employee_id: string | null;
  readonly price_amount: bigint;
  readonly effective_from: string;
}

const VALUE_SELECT = {
  id: true,
  option_group_id: true,
  name_mm: true,
  name_en: true,
  sort_order: true,
} as const;

@Injectable()
export class OptionsRepository {
  /** The service locked `FOR UPDATE` until commit; null when there is none. */
  async lockService(tx: Tx, id: string): Promise<LockedService | null> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM services WHERE id = ${id}::uuid FOR UPDATE`;
    if (locked.length === 0) return null;
    return tx.services.findUnique({
      where: { id },
      select: { id: true, pricing_mode: true, archived_at: true },
    });
  }

  /** Whether the service exists, and whether it is archived (a read of an archived one is a management read). */
  service(db: Tx, id: string): Promise<{ archived_at: Date | null; pricing_mode: number } | null> {
    return db.services.findUnique({
      where: { id },
      select: { archived_at: true, pricing_mode: true },
    });
  }

  /** The branch's own duration of the service when it is sold there (an ACTIVE `branch_services` row). */
  async branchDuration(db: Tx, serviceId: string, branchId: string): Promise<number | null> {
    const row = await db.branch_services.findFirst({
      where: { service_id: serviceId, branch_id: branchId, status: ServiceStatus.ACTIVE },
      select: { duration_minutes: true },
    });
    return row?.duration_minutes ?? null;
  }

  /** The current (non-archived) groups of the service with their current values, in order. */
  async currentGroups(db: Tx, serviceId: string): Promise<GroupRow[]> {
    const groups = await db.service_option_groups.findMany({
      where: { service_id: serviceId, archived_at: null },
      orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
      take: READ_ROW_CEILING + 1,
      select: {
        id: true,
        name_mm: true,
        name_en: true,
        sort_order: true,
        service_option_values: {
          where: { archived_at: null },
          orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
          take: READ_ROW_CEILING + 1,
          select: VALUE_SELECT,
        },
      },
    });
    assertWithinCeiling(groups, 'OptionsRepository.currentGroups');
    return groups.map(({ service_option_values, ...group }) => ({
      ...group,
      values: assertWithinCeiling(service_option_values, 'OptionsRepository.currentGroups values'),
    }));
  }

  /** Names of any values (archived ones included) — the labels of a warning item. */
  async valuesById(db: Tx, ids: readonly string[]): Promise<ValueRow[]> {
    const rows = await db.service_option_values.findMany({
      where: { id: { in: [...ids] } },
      select: VALUE_SELECT,
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'OptionsRepository.valuesById');
  }

  /** The current variants with their value ids in group order (`groupOrder`: group id → position). */
  async currentVariants(
    db: Tx,
    serviceId: string,
    valueOrder: ReadonlyMap<string, number>,
  ): Promise<VariantRow[]> {
    const variants = await db.service_variants.findMany({
      where: { service_id: serviceId, archived_at: null },
      take: READ_ROW_CEILING + 1,
      select: {
        id: true,
        variant_key: true,
        service_variant_values: { select: { option_value_id: true } },
      },
    });
    assertWithinCeiling(variants, 'OptionsRepository.currentVariants');
    return variants
      .map((variant) => ({
        id: variant.id,
        variant_key: variant.variant_key,
        value_ids: variant.service_variant_values
          .map((row) => row.option_value_id)
          .sort((a, b) => (valueOrder.get(a) ?? 0) - (valueOrder.get(b) ?? 0)),
      }))
      .sort((a, b) => compareOrder(a.value_ids, b.value_ids, valueOrder) || (a.id < b.id ? -1 : 1));
  }

  /**
   * The branches that sell each variant (reading 7): an ACTIVE `branch_services` row and a BRANCH-location,
   * non-archived price row of the variant effective on `today`. Branch ids ascending.
   */
  async soldAtBranches(
    db: Tx,
    serviceId: string,
    variantIds: readonly string[],
    today: string,
  ): Promise<Map<string, string[]>> {
    const rows = await db.service_prices.findMany({
      where: {
        service_id: serviceId,
        service_variant_id: { in: [...variantIds] },
        location_type: LocationType.BRANCH,
        employee_id: null,
        archived_at: null,
        effective_from: { lte: day(today) },
        OR: [{ effective_to: null }, { effective_to: { gte: day(today) } }],
        branch_services: { is: { status: ServiceStatus.ACTIVE } },
      },
      select: { service_variant_id: true, branch_id: true },
      orderBy: { branch_id: 'asc' },
      take: READ_ROW_CEILING + 1,
    });
    assertWithinCeiling(rows, 'OptionsRepository.soldAtBranches');
    const sold = new Map<string, string[]>();
    for (const row of rows) {
      if (row.service_variant_id === null) continue;
      sold.set(row.service_variant_id, [
        ...(sold.get(row.service_variant_id) ?? []),
        row.branch_id,
      ]);
    }
    return sold;
  }

  async insertGroups(
    tx: Tx,
    rows: readonly {
      id: string;
      service_id: string;
      name_mm: string;
      name_en: string | null;
      sort_order: number;
    }[],
  ): Promise<void> {
    if (rows.length > 0) await tx.service_option_groups.createMany({ data: [...rows] });
  }

  async insertValues(
    tx: Tx,
    rows: readonly {
      id: string;
      option_group_id: string;
      name_mm: string;
      name_en: string | null;
      sort_order: number;
    }[],
  ): Promise<void> {
    if (rows.length > 0) await tx.service_option_values.createMany({ data: [...rows] });
  }

  async updateGroup(
    tx: Tx,
    id: string,
    data: { name_mm: string; name_en: string | null; sort_order: number },
    at: Date,
  ): Promise<void> {
    await tx.service_option_groups.update({ where: { id }, data: { ...data, updated_at: at } });
  }

  async updateValue(
    tx: Tx,
    id: string,
    data: { name_mm: string; name_en: string | null; sort_order: number },
    at: Date,
  ): Promise<void> {
    await tx.service_option_values.update({ where: { id }, data: { ...data, updated_at: at } });
  }

  /** Parks the rows on a name of their own (`~<id>`, 37 characters) so a rename or a swap cannot collide. */
  async parkGroupNames(tx: Tx, ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    await tx.$executeRaw`
      UPDATE service_option_groups SET name_mm = '~' || id::text WHERE id = ANY(${[...ids]}::uuid[])`;
  }

  async parkValueNames(tx: Tx, ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    await tx.$executeRaw`
      UPDATE service_option_values SET name_mm = '~' || id::text WHERE id = ANY(${[...ids]}::uuid[])`;
  }

  async archiveGroups(tx: Tx, ids: readonly string[], at: Date): Promise<void> {
    if (ids.length === 0) return;
    await tx.service_option_groups.updateMany({
      where: { id: { in: [...ids] } },
      data: { archived_at: at, updated_at: at },
    });
  }

  async archiveValues(tx: Tx, ids: readonly string[], at: Date): Promise<void> {
    if (ids.length === 0) return;
    await tx.service_option_values.updateMany({
      where: { id: { in: [...ids] } },
      data: { archived_at: at, updated_at: at },
    });
  }

  async insertVariants(
    tx: Tx,
    serviceId: string,
    rows: readonly {
      id: string;
      variant_key: string;
      values: readonly { id: string; option_value_id: string }[];
    }[],
  ): Promise<void> {
    if (rows.length === 0) return;
    await tx.service_variants.createMany({
      data: rows.map((row) => ({
        id: row.id,
        service_id: serviceId,
        variant_key: row.variant_key,
      })),
    });
    await tx.service_variant_values.createMany({
      data: rows.flatMap((row) =>
        row.values.map((value) => ({
          id: value.id,
          service_variant_id: row.id,
          option_value_id: value.option_value_id,
        })),
      ),
    });
  }

  async archiveVariants(tx: Tx, ids: readonly string[], at: Date): Promise<void> {
    if (ids.length === 0) return;
    await tx.service_variants.updateMany({
      where: { id: { in: [...ids] } },
      data: { archived_at: at },
    });
  }

  /** Whether any of the variants has a current or future price row (`effective_to` null or ≥ today). */
  async hasOpenPrice(db: Tx, variantIds: readonly string[], today: string): Promise<boolean> {
    if (variantIds.length === 0) return false;
    const row = await db.service_prices.findFirst({
      where: {
        service_variant_id: { in: [...variantIds] },
        archived_at: null,
        OR: [{ effective_to: null }, { effective_to: { gte: day(today) } }],
      },
      select: { id: true },
    });
    return row !== null;
  }

  /**
   * The current or future price rows of the variants (`variantIds`), or of the service's variant-null
   * rows (`variantIds` = null), locked `FOR UPDATE`.
   */
  async lockOpenPrices(
    tx: Tx,
    serviceId: string,
    variantIds: readonly string[] | null,
    today: string,
  ): Promise<OpenPriceRow[]> {
    if (variantIds !== null && variantIds.length === 0) return [];
    const ids =
      variantIds === null
        ? await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM service_prices
            WHERE service_id = ${serviceId}::uuid AND service_variant_id IS NULL AND archived_at IS NULL
              AND (effective_to IS NULL OR effective_to >= ${today}::date)
            ORDER BY id LIMIT ${READ_ROW_CEILING + 1} FOR UPDATE`
        : await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM service_prices
            WHERE service_variant_id = ANY(${[...variantIds]}::uuid[]) AND archived_at IS NULL
              AND (effective_to IS NULL OR effective_to >= ${today}::date)
            ORDER BY id LIMIT ${READ_ROW_CEILING + 1} FOR UPDATE`;
    assertWithinCeiling(ids, 'OptionsRepository.lockOpenPrices');
    const rows = await tx.service_prices.findMany({
      where: { id: { in: ids.map((row) => row.id) } },
      orderBy: { id: 'asc' },
      take: READ_ROW_CEILING + 1,
      select: {
        id: true,
        service_variant_id: true,
        branch_id: true,
        location_type: true,
        employee_id: true,
        price_amount: true,
        effective_from: true,
      },
    });
    return rows.map((row) => ({ ...row, effective_from: isoDay(row.effective_from) }));
  }

  /** P2-RULE-04 #5: a row that started before today ends today; one starting today or later is archived. */
  async closeAsOfToday(
    tx: Tx,
    rows: readonly OpenPriceRow[],
    today: string,
    at: Date,
  ): Promise<void> {
    const ended = rows.filter((row) => row.effective_from < today).map((row) => row.id);
    const dropped = rows.filter((row) => row.effective_from >= today).map((row) => row.id);
    if (ended.length > 0)
      await tx.service_prices.updateMany({
        where: { id: { in: ended } },
        data: { effective_to: day(today), updated_at: at },
      });
    if (dropped.length > 0)
      await tx.service_prices.updateMany({
        where: { id: { in: dropped } },
        data: { archived_at: at, updated_at: at },
      });
  }

  /** `pricing_mode` and a new staleness token on the service (SIMPLE → OPTIONS). */
  async setPricingMode(tx: Tx, id: string, pricingMode: number, at: Date): Promise<void> {
    await tx.services.update({
      where: { id },
      data: { pricing_mode: pricingMode, updated_at: at },
    });
  }
}

/** Compare two value-id lists by the position of each value (group order, then value order). */
function compareOrder(
  a: readonly string[],
  b: readonly string[],
  order: ReadonlyMap<string, number>,
): number {
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    const diff = (order.get(a[i] ?? '') ?? 0) - (order.get(b[i] ?? '') ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}
