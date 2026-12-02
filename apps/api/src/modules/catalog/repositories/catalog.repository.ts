import { Injectable } from '@nestjs/common';
import { businessDateOf } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';
import type { PriceRow } from '../price-quote/resolve-price.js';

// The catalogue reads of the price quote and the eligibility check (Part 2 — the catalog module owns
// services, categories, branch_services, service_prices and employee_service_eligibilities). This
// change only reads them; the management screens come with add-service-catalogue / -prices.

export interface QuoteService {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly pricing_mode: number;
  readonly buffer_minutes: number;
  readonly status: number;
  readonly archived_at: Date | null;
  readonly service_categories: { readonly status: number; readonly archived_at: Date | null };
}

export interface BranchServiceRow {
  readonly service_id: string;
  readonly duration_minutes: number;
  readonly status: number;
}

const isoDate = (date: Date): string => businessDateOf(date);
const day = (date: string): Date => new Date(`${date}T00:00:00Z`);

@Injectable()
export class CatalogRepository {
  servicesWithCategory(db: Tx, serviceIds: readonly string[]): Promise<QuoteService[]> {
    return db.services.findMany({
      where: { id: { in: [...serviceIds] } },
      select: {
        id: true,
        name_mm: true,
        name_en: true,
        pricing_mode: true,
        buffer_minutes: true,
        status: true,
        archived_at: true,
        service_categories: { select: { status: true, archived_at: true } },
      },
    });
  }

  branchServices(
    db: Tx,
    branchId: string,
    serviceIds: readonly string[],
  ): Promise<BranchServiceRow[]> {
    return db.branch_services.findMany({
      where: { branch_id: branchId, service_id: { in: [...serviceIds] } },
      select: { service_id: true, duration_minutes: true, status: true },
    });
  }

  /**
   * The option values of each variant in group order, then value order — archived values included (a line
   * keeps the text of the combination it was sold with). add-option-services design D1 · task 3.4.
   */
  async variantValues(
    db: Tx,
    variantIds: readonly string[],
  ): Promise<Map<string, { name_mm: string; name_en: string | null }[]>> {
    if (variantIds.length === 0) return new Map();
    const rows = await db.service_variant_values.findMany({
      take: READ_ROW_CEILING + 1,
      where: { service_variant_id: { in: [...variantIds] } },
      select: {
        service_variant_id: true,
        service_option_values: {
          select: {
            name_mm: true,
            name_en: true,
            sort_order: true,
            service_option_groups: { select: { sort_order: true } },
          },
        },
      },
    });
    assertWithinCeiling(rows, 'CatalogRepository.variantValues');
    const byVariant = new Map<string, typeof rows>();
    for (const row of rows) {
      byVariant.set(row.service_variant_id, [
        ...(byVariant.get(row.service_variant_id) ?? []),
        row,
      ]);
    }
    return new Map(
      [...byVariant].map(([variantId, values]) => [
        variantId,
        values
          .map((row) => row.service_option_values)
          .sort(
            (a, b) =>
              a.service_option_groups.sort_order - b.service_option_groups.sort_order ||
              a.sort_order - b.sort_order,
          )
          .map((value) => ({ name_mm: value.name_mm, name_en: value.name_en })),
      ]),
    );
  }

  /** The non-archived price rows of the services at the branch, keyed by service id. */
  async priceRows(
    db: Tx,
    branchId: string,
    serviceIds: readonly string[],
  ): Promise<Map<string, PriceRow[]>> {
    const rows = await db.service_prices.findMany({
      where: { branch_id: branchId, service_id: { in: [...serviceIds] }, archived_at: null },
      select: {
        id: true,
        service_id: true,
        service_variant_id: true,
        location_type: true,
        employee_id: true,
        price_amount: true,
        duration_minutes: true,
        effective_from: true,
        effective_to: true,
      },
    });
    const byService = new Map<string, PriceRow[]>();
    for (const { service_id, effective_from, effective_to, ...row } of rows) {
      const list = byService.get(service_id) ?? [];
      list.push({
        ...row,
        effective_from: isoDate(effective_from),
        effective_to: effective_to === null ? null : isoDate(effective_to),
      });
      byService.set(service_id, list);
    }
    return byService;
  }

  /** A non-archived eligibility row of (employee, branch, service) effective on `date`. */
  async hasEligibility(
    db: Tx,
    key: { employee_id: string; branch_id: string; service_id: string; date: string },
  ): Promise<boolean> {
    const row = await db.employee_service_eligibilities.findFirst({
      where: {
        employee_id: key.employee_id,
        branch_id: key.branch_id,
        service_id: key.service_id,
        archived_at: null,
        effective_from: { lte: day(key.date) },
        OR: [{ effective_to: null }, { effective_to: { gte: day(key.date) } }],
      },
      select: { id: true },
    });
    return row !== null;
  }
}
