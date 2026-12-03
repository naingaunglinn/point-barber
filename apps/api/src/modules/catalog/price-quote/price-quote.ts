import { Injectable } from '@nestjs/common';
import {
  type BusinessDate,
  ErrorCode,
  LocationType,
  type Mmk,
  type PriceSource,
  type QuoteDto,
  ServicePricingMode,
  ServiceStatus,
  businessDateOf,
  moneyFromWire,
  moneyToWire,
  sumMoney,
  todayMmt,
  toMmtIso,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { DayLock } from '../../cash-closing/index.js';
import { SettingsReader, type SettingValues } from '../../platform/index.js';
import {
  type BranchServiceRow,
  CatalogRepository,
  type QuoteService,
} from '../repositories/catalog.repository.js';
import { type PriceRow, resolvePrice } from './resolve-price.js';

// The price quote — the only price calculator (P2-RULE-05 · D-SVC-04 · API-DATA-07 · add-walkin-visit-
// checkout design D12, built whole): BRANCH and HOME, the variant key, price sources 1 – 4, the
// transport fee and the block length. Sale lines call it in-process; P2.PRC.06 previews it. An item
// that cannot be sold is `sold: false` with a reason, never an error.

export type QuoteRefusal =
  | typeof ErrorCode.NOT_SOLD_HERE
  | typeof ErrorCode.VARIANT_REQUIRED
  | typeof ErrorCode.SERVICE_INACTIVE
  | typeof ErrorCode.CATEGORY_INACTIVE;

export interface QuoteInput {
  readonly branch_id: string;
  readonly location_type: number;
  readonly date: BusinessDate;
  readonly employee_id?: string | null;
  readonly items: readonly {
    readonly service_id: string;
    readonly service_variant_id?: string | null;
  }[];
}

export interface QuotedItem {
  readonly service_id: string;
  readonly service_variant_id: string | null;
  readonly sold: boolean;
  readonly reason: QuoteRefusal | null;
  readonly unit_price: Mmk | null;
  readonly duration_minutes: number | null;
  readonly buffer_minutes: number | null;
  readonly price_source: PriceSource | null;
  /** The service names, for a sale line's snapshot (not part of the Quote DTO). */
  readonly name_mm: string | null;
  readonly name_en: string | null;
  /**
   * The names of the chosen option values in group order, archived values included — the text of a sale
   * line's snapshot (add-option-services design D1 · D7); null for a simple service or a refused item.
   * Not part of the Quote DTO.
   */
  readonly option_values: readonly { name_mm: string; name_en: string | null }[] | null;
}

export interface Quote {
  readonly branch_id: string;
  readonly location_type: number;
  readonly date: BusinessDate;
  readonly employee_id: string | null;
  readonly complete: boolean;
  readonly items: readonly QuotedItem[];
  readonly transport_fee: Mmk;
  /** Σ unit price of the sold items; the transport fee is separate (Part 3 subtotal + fee). */
  readonly subtotal: Mmk;
  readonly duration_minutes: number;
  /** travel + Σ duration + Σ buffer + travel; travel = home_service.travel_minutes at HOME (P2-RULE-10). */
  readonly block_minutes: number;
}

const refused = (
  item: QuoteInput['items'][number],
  reason: QuoteRefusal,
  names: { name_mm: string; name_en: string | null } | null = null,
): QuotedItem => ({
  service_id: item.service_id,
  service_variant_id: item.service_variant_id ?? null,
  sold: false,
  reason,
  unit_price: null,
  duration_minutes: null,
  buffer_minutes: null,
  price_source: null,
  name_mm: names?.name_mm ?? null,
  name_en: names?.name_en ?? null,
  option_values: null,
});

/** An item the date-independent checks refuse: its position in the request and the first failing code. */
export interface ItemRefusal {
  readonly index: number;
  readonly code: QuoteRefusal;
}

/** One (date, barber) of `quoteEach`; `employee_id` null = the branch's own lengths and prices (no barber). */
export interface QuotePair {
  readonly date: BusinessDate;
  readonly employee_id: string | null;
}

export interface QuoteEachInput {
  readonly branch_id: string;
  readonly location_type: number;
  readonly items: QuoteInput['items'];
  readonly pairs: readonly QuotePair[];
}

/** The two settings a quote reads (`home_service.*`), when the caller has read them already. */
export type QuoteSettings = SettingValues<
  'home_service.transport_fee_amount' | 'home_service.travel_minutes'
>;

/** What `PriceQuote.sheet` holds for one request (add-availability-lookup design D3 · D5). */
export interface QuoteSheet {
  /** The items the date-independent checks refuse, in request order, each with its first failing code. */
  readonly refusals: readonly ItemRefusal[];
  /**
   * Per item, in request order: `branch_services.duration_minutes` and `services.buffer_minutes` — the lengths
   * an item takes when the quote without a barber cannot price it (owner AV1 · reading 12); null for a
   * service that does not exist or is not sold at the branch.
   */
  readonly branch_lengths: readonly ({
    readonly duration_minutes: number;
    readonly buffer_minutes: number;
  } | null)[];
  /** The quotes of `pairs`, in the order of `pairs`, resolved in memory. */
  quote(pairs: readonly QuotePair[]): Quote[];
}

/**
 * The first date-independent check that refuses an item (P2-RULE-05 · D-SVC-05): unknown service, INACTIVE
 * or archived service, INACTIVE or archived category, no ACTIVE `branch_services` row, an OPTIONS service
 * without a variant. Null = the item passes; its price on a date is the next question.
 */
function refusalOf(
  item: QuoteInput['items'][number],
  service: QuoteService | undefined,
  branchService: BranchServiceRow | undefined,
): QuoteRefusal | null {
  if (service === undefined) return ErrorCode.NOT_SOLD_HERE;
  if (service.status !== ServiceStatus.ACTIVE || service.archived_at !== null)
    return ErrorCode.SERVICE_INACTIVE;
  if (
    service.service_categories.status !== ServiceStatus.ACTIVE ||
    service.service_categories.archived_at !== null
  )
    return ErrorCode.CATEGORY_INACTIVE;
  if (branchService?.status !== ServiceStatus.ACTIVE) return ErrorCode.NOT_SOLD_HERE;
  if (
    service.pricing_mode === ServicePricingMode.OPTIONS &&
    (item.service_variant_id ?? null) === null
  )
    return ErrorCode.VARIANT_REQUIRED;
  return null;
}

@Injectable()
export class PriceQuote {
  constructor(
    private readonly repository: CatalogRepository,
    private readonly settings: SettingsReader,
    private readonly dayLock: DayLock,
    private readonly clock: Clock,
  ) {}

  /**
   * The date-independent part of the quote for a whole request (add-availability-lookup design D3 step 2):
   * the items that fail, in request order, each with the first failing code. Two loads, whatever the items.
   */
  async checkItems(db: Tx, branchId: string, items: QuoteInput['items']): Promise<ItemRefusal[]> {
    const serviceIds = [...new Set(items.map((item) => item.service_id))];
    const [services, branchServices] = await Promise.all([
      this.repository.servicesWithCategory(db, serviceIds),
      this.repository.branchServices(db, branchId, serviceIds),
    ]);
    const serviceOf = new Map(services.map((service) => [service.id, service]));
    const soldAt = new Map(branchServices.map((row) => [row.service_id, row]));
    return items.flatMap((item, index) => {
      const code = refusalOf(item, serviceOf.get(item.service_id), soldAt.get(item.service_id));
      return code === null ? [] : [{ index, code }];
    });
  }

  /** One pair: `quoteEach` with a single (date, employee) — there is only one calculator (P2-RULE-05). */
  async quote(db: Tx, input: QuoteInput): Promise<Quote> {
    const [quote] = await this.quoteEach(db, {
      branch_id: input.branch_id,
      location_type: input.location_type,
      items: input.items,
      pairs: [{ date: input.date, employee_id: input.employee_id ?? null }],
    });
    if (quote === undefined) throw new Error('PriceQuote.quoteEach answered no quote for one pair');
    return quote;
  }

  /**
   * The quote of the same items for many (date, barber) pairs, in the order of `pairs` — the catalogue,
   * the price rows, the variant names and the settings are loaded once, then every pair is resolved in
   * memory with `resolvePrice` (add-availability-lookup design D5). An item that cannot be sold is
   * `sold: false` with a reason, never an error.
   */
  async quoteEach(db: Tx, input: QuoteEachInput): Promise<Quote[]> {
    return (await this.sheet(db, input)).quote(input.pairs);
  }

  /**
   * The loads of a request, once (add-availability-lookup design D3 steps 2 and 6 · D4): the date-independent
   * refusals of every item and a function that quotes any number of (date, barber) pairs in memory, so that
   * `Availability` sends the catalogue statements once, not once for the checks and again for the quote.
   * `settings` are the two quote settings when the caller has read them with its own.
   */
  async sheet(
    db: Tx,
    input: Omit<QuoteEachInput, 'pairs'> & { readonly settings?: QuoteSettings },
  ): Promise<QuoteSheet> {
    const serviceIds = [...new Set(input.items.map((item) => item.service_id))];
    // A request with nothing to quote (only kept items with a fixed length — P3-RULE-06) loads nothing.
    const [services, branchServices, prices] =
      serviceIds.length === 0
        ? [[], [], new Map<string, PriceRow[]>()]
        : await Promise.all([
            this.repository.servicesWithCategory(db, serviceIds),
            this.repository.branchServices(db, input.branch_id, serviceIds),
            this.repository.priceRows(db, input.branch_id, serviceIds),
          ]);
    const serviceOf = new Map(services.map((service) => [service.id, service]));
    const soldAt = new Map(branchServices.map((row) => [row.service_id, row]));
    const optionValues = await this.repository.variantValues(
      db,
      input.items.flatMap((item) =>
        typeof item.service_variant_id === 'string' ? [item.service_variant_id] : [],
      ),
    );
    const home = input.location_type === LocationType.HOME;
    const settings =
      input.settings ??
      (await this.settings.effective(
        ['home_service.transport_fee_amount', 'home_service.travel_minutes'],
        input.branch_id,
      ));
    const travel = home ? settings['home_service.travel_minutes'] : 0;

    const refusals = input.items.flatMap((item, index): ItemRefusal[] => {
      const code = refusalOf(item, serviceOf.get(item.service_id), soldAt.get(item.service_id));
      return code === null ? [] : [{ index, code }];
    });
    const branchLengths = input.items.map((item) => {
      const service = serviceOf.get(item.service_id);
      const branchService = soldAt.get(item.service_id);
      return service === undefined || branchService === undefined
        ? null
        : {
            duration_minutes: branchService.duration_minutes,
            buffer_minutes: service.buffer_minutes,
          };
    });

    const quote = (pairs: readonly QuotePair[]): Quote[] =>
      pairs.map((pair) => {
        const items = input.items.map((item): QuotedItem => {
          const service = serviceOf.get(item.service_id);
          const names =
            service === undefined ? null : { name_mm: service.name_mm, name_en: service.name_en };
          const branchService = soldAt.get(item.service_id);
          const refusal = refusalOf(item, service, branchService);
          if (refusal !== null || service === undefined || branchService === undefined)
            return refused(item, refusal ?? ErrorCode.NOT_SOLD_HERE, names);
          const variantId =
            service.pricing_mode === ServicePricingMode.OPTIONS
              ? (item.service_variant_id ?? null)
              : null;
          const price = resolvePrice(prices.get(service.id) ?? [], {
            date: pair.date,
            location: input.location_type,
            employeeId: pair.employee_id,
            variantId,
          });
          if (price === null) return refused(item, ErrorCode.NOT_SOLD_HERE, names);
          return {
            service_id: service.id,
            service_variant_id: variantId,
            sold: true,
            reason: null,
            unit_price: price.row.price_amount as Mmk,
            duration_minutes: price.row.duration_minutes ?? branchService.duration_minutes,
            buffer_minutes: service.buffer_minutes,
            price_source: price.source,
            name_mm: service.name_mm,
            name_en: service.name_en,
            option_values: variantId === null ? null : (optionValues.get(variantId) ?? []),
          };
        });
        const sold = items.filter((item) => item.sold);
        const duration = sold.reduce((sum, item) => sum + (item.duration_minutes ?? 0), 0);
        const buffer = sold.reduce((sum, item) => sum + (item.buffer_minutes ?? 0), 0);
        return {
          branch_id: input.branch_id,
          location_type: input.location_type,
          date: pair.date,
          employee_id: pair.employee_id,
          complete: sold.length === items.length,
          items,
          transport_fee: moneyFromWire(home ? settings['home_service.transport_fee_amount'] : 0),
          subtotal: sumMoney(sold.map((item) => item.unit_price as Mmk)),
          duration_minutes: duration,
          block_minutes: travel + duration + buffer + travel,
        };
      });

    return { refusals, branch_lengths: branchLengths, quote };
  }

  /**
   * The date window of P2.PRC.06 (owner B11): after today + `booking.advance_window_days` → 422
   * `outside_window`; an earlier date whose branch-day is CLOSED → 422 `day_closed` with the DayLock
   * context. Read only — no lock.
   */
  async assertQuotable(db: Tx, branchId: string, date: BusinessDate): Promise<void> {
    const today = todayMmt(this.clock.now());
    const { 'booking.advance_window_days': window } = await this.settings.effective(
      ['booking.advance_window_days'],
      branchId,
    );
    const last = new Date(`${today}T00:00:00Z`);
    last.setUTCDate(last.getUTCDate() + window);
    if (date > businessDateOf(last)) throw new ProblemException(ErrorCode.OUTSIDE_WINDOW, 422);
    if (date >= today) return;
    const closed = await this.dayLock.closedDay(db, branchId, date);
    if (closed === null) return;
    throw new ProblemException(ErrorCode.DAY_CLOSED, 422, {
      context: {
        branch_id: branchId,
        business_date: date,
        closed_at: toMmtIso(closed.closed_at),
        closed_by: closed.closed_by,
        correction_path: 'reopen',
      },
    });
  }
}

/** The wire form of a quote (P2.PRC.06 `Quote` — API-DATA-02: amounts through moneyToWire). */
export function toQuoteDto(quote: Quote): QuoteDto {
  return {
    branch_id: quote.branch_id,
    location_type: quote.location_type as QuoteDto['location_type'],
    date: quote.date,
    employee_id: quote.employee_id,
    complete: quote.complete,
    items: quote.items.map((item) => ({
      service_id: item.service_id,
      service_variant_id: item.service_variant_id,
      sold: item.sold,
      reason: item.reason,
      unit_price_amount: item.unit_price === null ? null : moneyToWire(item.unit_price),
      duration_minutes: item.duration_minutes,
      buffer_minutes: item.buffer_minutes,
      price_source: item.price_source,
    })),
    transport_fee_amount: moneyToWire(quote.transport_fee),
    subtotal_amount: moneyToWire(quote.subtotal),
    duration_minutes: quote.duration_minutes,
    block_minutes: quote.block_minutes,
  };
}
