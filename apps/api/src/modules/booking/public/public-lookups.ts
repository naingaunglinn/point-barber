import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type PublicAvailabilityDatesDto,
  type PublicAvailabilityDatesQuery,
  type PublicAvailabilityNextDto,
  type PublicAvailabilityNextQuery,
  type PublicAvailabilitySlotsDto,
  type PublicAvailabilitySlotsQuery,
  type PublicQuoteDto,
  type Mmk,
  type PublicQuoteRequest,
  moneyToWire,
  sumMoney,
  toMmtIso,
} from '@point/shared';

import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { PriceQuote } from '../../catalog/index.js';
import { SettingsReader } from '../../platform/index.js';
import { Availability, askedOf, itemsOf } from '../../scheduling/index.js';
import type { ResolvedBranch } from './public-branches.js';

// P3.PUB.02 – 05 (add-public-booking-modal design D5 · P2-RULE-10 · API-PUB-02 · API-IDEM-06): #33's `Availability` and
// #4 / #14's `PriceQuote` behind the public DTOs. The handler answers 422 `too_many_services` for more items than
// `booking.public_max_services` before any lookup, then calls the function in a `REPEATABLE READ READ ONLY`
// snapshot exactly as the staff lookups do, without the staff read-scope check; the DTOs hold no block member.

@Injectable()
export class PublicLookups {
  constructor(
    private readonly availability: Availability,
    private readonly quotes: PriceQuote,
    private readonly settings: SettingsReader,
    private readonly transactions: TransactionRunner,
  ) {}

  /** 422 `too_many_services` when `count` items exceed the setting of the branch. */
  async assertWithinCap(branchId: string, count: number): Promise<void> {
    const { 'booking.public_max_services': cap } = await this.settings.effective(
      ['booking.public_max_services'],
      branchId,
    );
    if (count > cap) throw new ProblemException(ErrorCode.TOO_MANY_SERVICES, 422);
  }

  async dates(
    branch: ResolvedBranch,
    query: PublicAvailabilityDatesQuery,
  ): Promise<PublicAvailabilityDatesDto> {
    await this.assertWithinCap(branch.id, query.item.length);
    const days = await this.transactions.snapshot((db) =>
      this.availability.dates(db, {
        branch_id: branch.id,
        location_type: query.location_type,
        items: itemsOf(query.item),
        employee_ids: askedOf(query.employee_id),
        ...(query.from === undefined ? {} : { from: query.from }),
        ...(query.to === undefined ? {} : { to: query.to }),
      }),
    );
    return {
      window: { from: days.window.from, to: days.window.to },
      no_eligible_employee: days.no_eligible_employee,
      dates: days.days.map((day) => ({
        date: day.date,
        state: day.state,
        first_slot_at: day.first_slot_at === null ? null : toMmtIso(day.first_slot_at),
        closure_notice_mm: day.closure?.notice_mm ?? null,
        closure_notice_en: day.closure?.notice_en ?? null,
      })),
      next_available_at: days.next_available_at === null ? null : toMmtIso(days.next_available_at),
    };
  }

  async slots(
    branch: ResolvedBranch,
    query: PublicAvailabilitySlotsQuery,
  ): Promise<PublicAvailabilitySlotsDto> {
    await this.assertWithinCap(branch.id, query.item.length);
    const day = await this.transactions.snapshot((db) =>
      this.availability.slots(db, {
        branch_id: branch.id,
        location_type: query.location_type,
        items: itemsOf(query.item),
        employee_ids: askedOf(query.employee_id),
        date: query.date,
      }),
    );
    return {
      date: day.date,
      slot_interval_minutes: day.interval,
      duration_minutes: day.duration_minutes,
      no_eligible_employee: day.no_eligible_employee,
      slots: day.starts.map((start) => ({
        starts_at: toMmtIso(start.starts_at),
        ends_at: toMmtIso(start.ends_at),
        employee_ids: [...start.employee_ids],
      })),
      next_available_at: day.next_available_at === null ? null : toMmtIso(day.next_available_at),
    };
  }

  async next(
    branch: ResolvedBranch,
    query: PublicAvailabilityNextQuery,
  ): Promise<PublicAvailabilityNextDto> {
    await this.assertWithinCap(branch.id, query.item.length);
    const rows = await this.transactions.snapshot((db) =>
      this.availability.next(db, {
        branch_id: branch.id,
        location_type: query.location_type,
        items: itemsOf(query.item),
        employee_ids: query.employee_id.length === 0 ? null : query.employee_id,
      }),
    );
    return {
      items: rows.map((row) => ({
        employee_id: row.employee_id,
        next_available_at: row.next_available_at === null ? null : toMmtIso(row.next_available_at),
      })),
    };
  }

  /** P3.PUB.05 — the review step's price: the barber's price when one is chosen, the branch's when not (P3-RULE-05). */
  async quote(branch: ResolvedBranch, body: PublicQuoteRequest): Promise<PublicQuoteDto> {
    await this.assertWithinCap(branch.id, body.items.length);
    const quote = await this.transactions.snapshot((db) => this.quoteIn(db, branch, body));
    return {
      complete: quote.complete,
      items: quote.items.map((item) => ({
        service_id: item.service_id,
        service_variant_id: item.service_variant_id,
        service_name_mm: item.name_mm ?? '',
        service_name_en: item.name_en,
        variant_label_mm:
          item.option_values === null ? null : labelOf(item.option_values, 'name_mm'),
        variant_label_en:
          item.option_values === null ? null : labelOf(item.option_values, 'name_en'),
        sold: item.sold,
        reason: item.reason,
        unit_price_amount: item.unit_price === null ? null : moneyToWire(item.unit_price),
        duration_minutes: item.duration_minutes,
      })),
      transport_fee_amount: body.location_type === 2 ? moneyToWire(quote.transport_fee) : null,
      total_amount: moneyToWire(
        sumMoney([quote.subtotal, body.location_type === 2 ? quote.transport_fee : (0n as Mmk)]),
      ),
      duration_minutes: quote.duration_minutes,
    };
  }

  private quoteIn(db: Tx, branch: ResolvedBranch, body: PublicQuoteRequest) {
    return this.quotes.quote(db, {
      branch_id: branch.id,
      location_type: body.location_type,
      date: body.date,
      employee_id: body.employee_id ?? null,
      items: body.items,
    });
  }
}

/** The option values' names joined as the line text: `Black · Short`; the English one only when every value has it. */
function labelOf(
  values: readonly { name_mm: string; name_en: string | null }[],
  member: 'name_mm' | 'name_en',
): string | null {
  const names = values.map((value) => value[member]);
  return names.every((name): name is string => name !== null) ? names.join(' · ') : null;
}
