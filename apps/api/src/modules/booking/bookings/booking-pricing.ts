import { Injectable } from '@nestjs/common';
import { type BusinessDate, ErrorCode, LocationType, type Mmk, sumMoney } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { PriceQuote, type Quote, type QuoteRefusal } from '../../catalog/index.js';

// `BookingPricing` (add-staff-booking design D1 · D4 steps 2 and 8 · P3-RULE-04 #5 · P3-RULE-05): the quote of a
// booking's items for its branch, location, barber and business date — the one calculator of `catalog`
// (P2-RULE-05) — and the snapshot a booking stores from it. Nobody types a price into a booking.

export interface PricingInput {
  readonly branch_id: string;
  readonly location_type: number;
  readonly date: BusinessDate;
  readonly employee_id: string;
  readonly items: readonly { service_id: string; service_variant_id?: string | null }[];
}

/** One item of the snapshot, in request order (`sort_order` = position + 1). */
export interface SnapshotItem {
  readonly service_id: string;
  readonly service_variant_id: string | null;
  readonly unit_price: Mmk;
  readonly duration_minutes: number;
  readonly buffer_minutes: number;
}

export interface BookingSnapshot {
  readonly items: readonly SnapshotItem[];
  /** `home_service.transport_fee_amount` for HOME, `null` for BRANCH (the column stays NULL). */
  readonly transport_fee: Mmk | null;
  readonly subtotal: Mmk;
  readonly total: Mmk;
}

/** An item the quote does not sell: its position, the reason and the field that names it (P3-RULE-04 #3). */
export interface RefusedItem {
  readonly index: number;
  readonly code: QuoteRefusal;
  readonly field: string;
}

@Injectable()
export class BookingPricing {
  constructor(private readonly quotes: PriceQuote) {}

  quote(db: Tx, input: PricingInput): Promise<Quote> {
    return this.quotes.quote(db, input);
  }

  /** The items of the quote that cannot be sold, in request order; the first one's reason is the problem's code. */
  refusals(quote: Quote): RefusedItem[] {
    return quote.items.flatMap((item, index): RefusedItem[] => {
      if (item.sold) return [];
      const code = item.reason ?? ErrorCode.NOT_SOLD_HERE;
      const member = code === ErrorCode.VARIANT_REQUIRED ? 'service_variant_id' : 'service_id';
      return [{ index, code, field: `items[${index}].${member}` }];
    });
  }

  /** The snapshot of a complete quote: each item's price, duration and buffer, and the totals (money module). */
  snapshot(quote: Quote): BookingSnapshot {
    const items = quote.items.map((item) => ({
      service_id: item.service_id,
      service_variant_id: item.service_variant_id,
      unit_price: item.unit_price ?? (0n as Mmk),
      duration_minutes: item.duration_minutes ?? 0,
      buffer_minutes: item.buffer_minutes ?? 0,
    }));
    const subtotal = sumMoney(items.map((item) => item.unit_price));
    const transportFee = quote.location_type === LocationType.HOME ? quote.transport_fee : null;
    return {
      items,
      transport_fee: transportFee,
      subtotal,
      total: sumMoney([subtotal, transportFee ?? (0n as Mmk)]),
    };
  }
}
