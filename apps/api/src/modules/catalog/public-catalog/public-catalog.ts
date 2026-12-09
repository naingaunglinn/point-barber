import { Injectable } from '@nestjs/common';
import {
  LocationType,
  type Mmk,
  type PublicOptionGrid,
  type PublicOverviewService,
  type PublicService,
  type PublicServiceGroup,
  ServicePricingMode,
  moneyToWire,
  optionLabel,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { type PublicBranchServiceGroup, publicImagePath } from '../../platform/index.js';
import { CatalogRepository } from '../repositories/catalog.repository.js';
import { PublicCatalogRepository } from '../repositories/public-catalog.repository.js';
import { type PriceRow, resolvePrice } from '../price-quote/resolve-price.js';

// The public reads of the catalogue (add-public-website-pages design D1 · D4 · P8.PUB.01 / 03 · FE-HOME-03 ·
// FE-BR-03): the services overview of the home page — never a price — and the services of a branch page,
// with prices only when the owner shows them. The price is the price resolution of #4 (`resolvePrice`).

/** `duration_minutes` when every duration is the same, else `duration_range` (spec "A duration that differs"). */
export function durationOf(durations: readonly number[]): {
  duration_minutes: number | null;
  duration_range: { min: number; max: number } | null;
} {
  const min = Math.min(...durations);
  const max = Math.max(...durations);
  if (durations.length === 0) return { duration_minutes: null, duration_range: null };
  return min === max
    ? { duration_minutes: min, duration_range: null }
    : { duration_minutes: null, duration_range: { min, max } };
}

/** Rows grouped by category in the order they arrive (catalogue order). */
function byCategory<R extends { service_categories: { id: string } }, I>(
  rows: readonly R[],
  item: (row: R) => I,
): { category: R['service_categories']; items: I[] }[] {
  const groups: { category: R['service_categories']; items: I[] }[] = [];
  for (const row of rows) {
    const last = groups.at(-1);
    if (last?.category.id === row.service_categories.id) last.items.push(item(row));
    else groups.push({ category: row.service_categories, items: [item(row)] });
  }
  return groups;
}

const named = (category: { id: string; name_mm: string; name_en: string | null }) => ({
  id: category.id,
  name_mm: category.name_mm,
  name_en: category.name_en,
});

/** A service the booking modal lists, with its option grid; prices come from `PriceQuote` (add-public-booking-modal design D4). */
export interface BookableService {
  readonly id: string;
  readonly category: { id: string; name_mm: string; name_en: string | null; sort_order: number };
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly public_description_mm: string | null;
  readonly public_description_en: string | null;
  readonly image_url: string | null;
  readonly pricing_mode: 1 | 2;
  readonly option_groups: readonly {
    id: string;
    name_mm: string;
    name_en: string | null;
    values: readonly { id: string; name_mm: string; name_en: string | null }[];
  }[];
  /** The live cells, each with the ids of its option values in group order and its two labels. */
  readonly variants: readonly {
    id: string;
    value_ids: readonly string[];
    label_mm: string;
    label_en: string | null;
  }[];
  /** A barber-level price row of the service is effective on the date at the branch and location (one query). */
  readonly price_varies_by_barber: boolean;
}

@Injectable()
export class PublicCatalog {
  constructor(
    private readonly repository: PublicCatalogRepository,
    private readonly prices: CatalogRepository,
  ) {}

  /** P8.PUB.01 — categories in catalogue order with their services sold at a public branch (PS3 ★). */
  async servicesForSite(db: Tx): Promise<PublicServiceGroup[]> {
    const rows = await this.repository.sitServices(db);
    return byCategory(rows, (row): PublicOverviewService => ({
      service_id: row.id,
      name_mm: row.name_mm,
      name_en: row.name_en,
      public_description_mm: row.public_description_mm,
      public_description_en: row.public_description_en,
      image_url: publicImagePath(row.image_attachment_id),
      ...durationOf(row.branch_services.map((sold) => sold.duration_minutes)),
    })).map((group) => ({ category: named(group.category), items: group.items }));
  }

  /** P8.PUB.03 — the services sold at a branch; price members only with `withPrices` (D4). */
  async branchServices(
    db: Tx,
    query: { readonly branch_id: string; readonly date: string; readonly withPrices: boolean },
  ): Promise<PublicBranchServiceGroup[]> {
    const rows = await this.repository.branchSold(db, query.branch_id);
    const serviceIds = rows.map((row) => row.id);
    const priceRows = query.withPrices
      ? await this.prices.priceRows(db, query.branch_id, serviceIds)
      : new Map<string, PriceRow[]>();
    const homeIds = query.withPrices
      ? await this.repository.homeEligibleServiceIds(db, query.branch_id, query.date)
      : new Set<string>();
    return byCategory(rows, (row): PublicService => {
      const base: PublicService = {
        service_id: row.id,
        name_mm: row.name_mm,
        name_en: row.name_en,
        public_description_mm: row.public_description_mm,
        public_description_en: row.public_description_en,
        image_url: publicImagePath(row.image_attachment_id),
        pricing_mode:
          row.pricing_mode === ServicePricingMode.OPTIONS
            ? ServicePricingMode.OPTIONS
            : ServicePricingMode.SIMPLE,
        ...durationOf(row.branch_services.map((sold) => sold.duration_minutes)),
      };
      if (!query.withPrices) return base;
      const own = priceRows.get(row.id) ?? [];
      const wire = (price: PriceRow | undefined) =>
        price === undefined ? null : moneyToWire(price.price_amount as Mmk);
      const key = { date: query.date, employeeId: null, variantId: null } as const;
      const homePrice = homeIds.has(row.id)
        ? resolvePrice(own, { ...key, location: LocationType.HOME })?.row
        : undefined;
      if (row.pricing_mode === ServicePricingMode.OPTIONS) {
        const branchDuration = row.branch_services[0]?.duration_minutes ?? 0;
        const grid: PublicOptionGrid = {
          groups: row.service_option_groups.map((group) => ({
            id: group.id,
            name_mm: group.name_mm,
            name_en: group.name_en,
            values: group.service_option_values,
          })),
          cells: row.service_variants.flatMap((variant) => {
            const price = resolvePrice(own, {
              ...key,
              location: LocationType.BRANCH,
              variantId: variant.id,
            })?.row;
            if (price === undefined) return [];
            const chosen = new Set(variant.service_variant_values.map((v) => v.option_value_id));
            return [
              {
                value_ids: row.service_option_groups.flatMap((group) =>
                  group.service_option_values.filter((v) => chosen.has(v.id)).map((v) => v.id),
                ),
                price_amount: moneyToWire(price.price_amount as Mmk),
                duration_minutes: price.duration_minutes ?? branchDuration,
              },
            ];
          }),
        };
        return { ...base, option_grid: grid };
      }
      const shop = resolvePrice(own, { ...key, location: LocationType.BRANCH })?.row;
      return {
        ...base,
        price_amount: wire(shop),
        price_varies_by_barber: own.some(
          (price) =>
            price.employee_id !== null &&
            price.location_type === LocationType.BRANCH &&
            price.service_variant_id === null &&
            price.effective_from <= query.date &&
            (price.effective_to === null || query.date <= price.effective_to),
        ),
        ...(homePrice === undefined ? {} : { home_price_amount: wire(homePrice) }),
      };
    }).map((group) => ({ category: named(group.category), items: group.items }));
  }

  /**
   * The services of the branch the modal can offer, in catalogue order, at most `take` (P3.PUB.01 · design D4).
   * `price_varies_by_barber` reads the barber-level rows of the location effective on `date` in one query.
   */
  async bookableServices(
    db: Tx,
    query: {
      readonly branch_id: string;
      readonly date: string;
      readonly location_type: number;
      readonly take: number;
    },
  ): Promise<BookableService[]> {
    const rows = await this.repository.bookableAt(db, query.branch_id, query.take);
    const priceRows = await this.prices.priceRows(
      db,
      query.branch_id,
      rows.map((row) => row.id),
    );
    return rows.map((row): BookableService => {
      const groups = row.service_option_groups.map((group) => ({
        id: group.id,
        name_mm: group.name_mm,
        name_en: group.name_en,
        values: group.service_option_values,
      }));
      const own = priceRows.get(row.id) ?? [];
      return {
        id: row.id,
        category: row.service_categories,
        name_mm: row.name_mm,
        name_en: row.name_en,
        public_description_mm: row.public_description_mm,
        public_description_en: row.public_description_en,
        image_url: publicImagePath(row.image_attachment_id),
        pricing_mode: row.pricing_mode === ServicePricingMode.OPTIONS ? 2 : 1,
        option_groups: groups,
        variants: row.service_variants.map((variant) => {
          const chosen = new Set(variant.service_variant_values.map((v) => v.option_value_id));
          const values = groups.flatMap((group) => group.values.filter((v) => chosen.has(v.id)));
          return {
            id: variant.id,
            value_ids: values.map((v) => v.id),
            label_mm: optionLabel(values, 'my'),
            label_en: values.every((v) => v.name_en !== null) ? optionLabel(values, 'en') : null,
          };
        }),
        price_varies_by_barber: own.some(
          (price) =>
            price.employee_id !== null &&
            price.location_type === query.location_type &&
            price.effective_from <= query.date &&
            (price.effective_to === null || query.date <= price.effective_to),
        ),
      };
    });
  }
}

/** The home-service rule of P3.PUB.01 `home_available` (proposal reading 8 · D-BKG-22). */
@Injectable()
export class HomeService {
  constructor(private readonly repository: PublicCatalogRepository) {}

  /** A service sold here with an ACTIVE barber assigned here whose eligibility has `home_allowed` on `date`. */
  async availableAt(
    db: Tx,
    query: { readonly branch_id: string; readonly date: string },
  ): Promise<boolean> {
    return (await this.repository.homeEligibleServiceIds(db, query.branch_id, query.date)).size > 0;
  }
}
