import { Inject, Injectable } from '@nestjs/common';
import {
  LocationType,
  PUBLIC_OPTIONS_MAX_ROWS,
  type PublicBookingOptionsDto,
  moneyToWire,
  plusDays,
  todayMmt,
} from '@point/shared';
import type { Logger } from 'pino';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { Eligibility, PriceQuote, PublicCatalog, type QuotedItem } from '../../catalog/index.js';
import { Assignments } from '../../people/index.js';
import { SettingsReader, WebsiteDirectory } from '../../platform/index.js';
import type { ResolvedBranch } from './public-branches.js';

// P3.PUB.01 (add-public-booking-modal design D4 · FE-BK-05 – 07 · API-PUB-02): the booking options of one branch and
// location, built in the caller's `REPEATABLE READ READ ONLY` snapshot. Services and cells are listed only when
// `PriceQuote.quoteEach` sells them today; barbers are the ACTIVE employees assigned and eligible on a date of the
// advance window, with public fields only.

const key = (serviceId: string, variantId: string | null): string =>
  `${serviceId}:${variantId ?? ''}`;

@Injectable()
export class PublicBookingOptions {
  constructor(
    private readonly catalog: PublicCatalog,
    private readonly quotes: PriceQuote,
    private readonly assignments: Assignments,
    private readonly eligibility: Eligibility,
    private readonly directory: WebsiteDirectory,
    private readonly settings: SettingsReader,
    private readonly clock: Clock,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  async build(
    db: Tx,
    query: { readonly branch: ResolvedBranch; readonly location_type: 1 | 2 },
  ): Promise<PublicBookingOptionsDto> {
    const branchId = query.branch.id;
    const today = todayMmt(this.clock.now());
    const rules = await this.settings.effective(
      [
        'booking.slot_interval_minutes',
        'booking.advance_window_days',
        'booking.customer_change_cutoff_minutes',
        'booking.public_max_services',
        'home_service.transport_fee_amount',
      ],
      branchId,
    );
    const last = plusDays(today, rules['booking.advance_window_days']);

    const listed = await this.catalog.bookableServices(db, {
      branch_id: branchId,
      date: today,
      location_type: query.location_type,
      take: PUBLIC_OPTIONS_MAX_ROWS + 1,
    });
    if (listed.length > PUBLIC_OPTIONS_MAX_ROWS) {
      this.log.warn({ branch_id: branchId }, 'public booking options: the service read was capped');
      listed.length = PUBLIC_OPTIONS_MAX_ROWS;
    }

    // Which service and which cell is sold today at this location (Recorded reading 9).
    const asked = listed.flatMap((service) =>
      service.pricing_mode === 2
        ? service.variants.map((variant) => ({
            service_id: service.id,
            service_variant_id: variant.id,
          }))
        : [{ service_id: service.id }],
    );
    const [quote] =
      asked.length === 0
        ? []
        : await this.quotes.quoteEach(db, {
            branch_id: branchId,
            location_type: query.location_type,
            items: asked,
            pairs: [{ date: today, employee_id: null }],
          });
    const sold = new Map<string, QuotedItem>();
    for (const item of quote?.items ?? []) {
      if (item.sold) sold.set(key(item.service_id, item.service_variant_id), item);
    }

    const services = listed.flatMap((service): PublicBookingOptionsDto['services'] => {
      const base = {
        id: service.id,
        category_id: service.category.id,
        name_mm: service.name_mm,
        name_en: service.name_en,
        public_description_mm: service.public_description_mm,
        public_description_en: service.public_description_en,
        image_url: service.image_url,
        price_varies_by_barber: service.price_varies_by_barber,
      };
      if (service.pricing_mode === 1) {
        const item = sold.get(key(service.id, null));
        if (item === undefined || item.unit_price === null) return [];
        return [
          {
            ...base,
            pricing_mode: 1 as const,
            price_amount: moneyToWire(item.unit_price),
            duration_minutes: item.duration_minutes,
            option_groups: [],
            variants: [],
          },
        ];
      }
      const variants = service.variants.flatMap((variant) => {
        const item = sold.get(key(service.id, variant.id));
        if (item === undefined || item.unit_price === null || item.duration_minutes === null)
          return [];
        return [
          {
            id: variant.id,
            value_ids: [...variant.value_ids],
            label_mm: variant.label_mm,
            label_en: variant.label_en,
            price_amount: moneyToWire(item.unit_price),
            duration_minutes: item.duration_minutes,
          },
        ];
      });
      if (variants.length === 0) return [];
      return [
        {
          ...base,
          pricing_mode: 2 as const,
          price_amount: null,
          duration_minutes: null,
          option_groups: service.option_groups.map((group) => ({
            id: group.id,
            name_mm: group.name_mm,
            name_en: group.name_en,
            values: group.values.map((value) => ({ ...value })),
          })),
          variants,
        },
      ];
    });

    const barbers = await this.barbersOf(
      db,
      branchId,
      today,
      last,
      services.map((s) => s.id),
    );
    const categories = [
      ...new Map(
        listed
          .filter((service) => services.some((row) => row.id === service.id))
          .map((service) => [service.category.id, service.category] as const),
      ).values(),
    ].map((category) => ({
      id: category.id,
      name_mm: category.name_mm,
      name_en: category.name_en,
      sort_order: category.sort_order,
    }));

    return {
      branch: query.branch.branch,
      location_type: query.location_type,
      home_available: barbers.some((barber) => barber.home_service_ids.length > 0),
      categories,
      services,
      barbers,
      transport_fee_amount:
        query.location_type === LocationType.HOME
          ? rules['home_service.transport_fee_amount']
          : null,
      rules: {
        slot_interval_minutes: rules['booking.slot_interval_minutes'],
        advance_window_days: rules['booking.advance_window_days'],
        customer_change_cutoff_minutes: rules['booking.customer_change_cutoff_minutes'],
        max_services: rules['booking.public_max_services'],
      },
    };
  }

  /** ACTIVE employees assigned here and eligible for a listed service on a date of the window; public fields only. */
  private async barbersOf(
    db: Tx,
    branchId: string,
    from: string,
    to: string,
    serviceIds: readonly string[],
  ): Promise<PublicBookingOptionsDto['barbers']> {
    if (serviceIds.length === 0) return [];
    const [assigned, shop, home, profiles] = await Promise.all([
      this.assignments.activeAssignedByDate(db, { branch_id: branchId, from, to }),
      this.eligibility.eligibleByDate(db, {
        branch_id: branchId,
        service_ids: serviceIds,
        home: false,
        from,
        to,
      }),
      this.eligibility.eligibleByDate(db, {
        branch_id: branchId,
        service_ids: serviceIds,
        home: true,
        from,
        to,
      }),
      this.directory.activeProfiles(),
    ]);
    const union = (days: typeof shop): Map<string, Set<string>> => {
      const out = new Map<string, Set<string>>();
      for (const [date, day] of days) {
        const here = new Set(assigned.get(date) ?? []);
        for (const [employee, services] of day.services) {
          if (!here.has(employee)) continue;
          const set = out.get(employee) ?? new Set<string>();
          for (const id of services) set.add(id);
          out.set(employee, set);
        }
      }
      return out;
    };
    const shopOf = union(shop);
    const homeOf = union(home);
    return profiles.flatMap((profile) => {
      const services = shopOf.get(profile.employee_id);
      if (services === undefined || services.size === 0) return [];
      return [
        {
          id: profile.employee_id,
          name_mm: profile.name_mm,
          name_en: profile.name_en,
          photo_url: profile.public_profile ? profile.photo_url : null,
          public_specialty_mm: profile.public_profile ? profile.public_specialty_mm : null,
          public_specialty_en: profile.public_profile ? profile.public_specialty_en : null,
          service_ids: [...services],
          home_service_ids: [...(homeOf.get(profile.employee_id) ?? [])],
        },
      ];
    });
  }
}
