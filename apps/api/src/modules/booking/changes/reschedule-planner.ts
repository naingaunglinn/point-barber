import { Injectable } from '@nestjs/common';
import {
  type BusinessDate,
  ErrorCode,
  LocationType,
  type Mmk,
  type RescheduleRequest,
  businessDateOf,
  sumMoney,
  toDate,
  toMmtIso,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { SettingsReader } from '../../platform/index.js';
import {
  Availability,
  type AvailabilityDay,
  type AvailabilityItem,
  type FixedAvailabilityItem,
} from '../../scheduling/index.js';
import { BookingBlock, type BookingTimes } from '../bookings/booking-block.js';
import { slotTakenProblem } from '../bookings/booking-create.js';
import { BookingPricing } from '../bookings/booking-pricing.js';
import { NextFree } from '../bookings/next-free.js';
import type { ChangeBooking, ChangeItem } from '../repositories/booking-changes.repository.js';

// `ReschedulePlanner.plan` (add-booking-reschedule-cancel design D1 · D3 – D6 · P3-RULE-05 / 06 · D-BKG-12): what a
// reschedule would make of a booking — the items classified (kept / changed / added / removed), priced (D4), blocked
// (D5) and checked against the one availability call of D6. It reads only; the preview shows the plan and the confirm
// writes it. The first thing that makes the new time impossible is `problem` (a 422 or 409 the confirm raises and the
// preview turns into `available` = false); what is wrong with the request itself (an item of another booking, a home
// booking without an address) is thrown at once.

/**
 * What the planner reads of a request: the staff `RescheduleRequest` and the manage link's mapped one both fit. The
 * stale check (`expected_updated_at`) and the price check (`expected_total_amount`) belong to the callers.
 */
export type PlanRequest = Pick<
  RescheduleRequest,
  | 'starts_at'
  | 'booked_employee_id'
  | 'location_type'
  | 'home_address'
  | 'home_address_note'
  | 'items'
>;

export type PlannedKind = 'kept' | 'changed' | 'added';
export type PriceReason = 'time_only' | 'items_changed' | 'barber_or_location_changed';

export interface PlannedItem {
  readonly booking_item_id: string | null;
  readonly service_id: string;
  readonly service_variant_id: string | null;
  readonly kind: PlannedKind;
  readonly unit_price: Mmk;
  readonly duration_minutes: number;
  readonly buffer_minutes: number;
  /** The row took its price from a fresh quote (a changed or added item, or every item after a barber / location change). */
  readonly repriced: boolean;
}

export interface ReschedulePlan {
  readonly booking: ChangeBooking;
  /** `all` = the barber or the location changed, so every item is quoted again (D4). */
  readonly mode: 'all' | 'changed';
  readonly employee_id: string;
  readonly location_type: number;
  readonly home_address: string | null;
  readonly home_address_note: string | null;
  readonly transport_fee: Mmk | null;
  readonly travel_minutes: number;
  readonly times: BookingTimes;
  readonly items: readonly PlannedItem[];
  readonly removed_item_ids: readonly string[];
  readonly old_total: Mmk;
  readonly new_total: Mmk;
  readonly price_reason: PriceReason;
  /** Nothing changes: the confirm writes nothing (proposal reading 7). */
  readonly noop: boolean;
  readonly problem: ProblemException | null;
}

/** The problems the preview answers as `available` = false instead of an error (proposal reading 2). */
const UNAVAILABLE_STATUS = new Set<number>([409, 422]);

const sameVariant = (a: string | null | undefined, b: string | null | undefined): boolean =>
  (a ?? null) === (b ?? null);

/** The total of a booking: its items and the HOME transport fee (never stored — P3-RULE-05). */
export function totalOf(items: readonly { unit_price: Mmk }[], fee: Mmk | null): Mmk {
  return sumMoney([...items.map((item) => item.unit_price), fee ?? (0n as Mmk)]);
}

@Injectable()
export class ReschedulePlanner {
  constructor(
    private readonly pricing: BookingPricing,
    private readonly availability: Availability,
    private readonly settings: SettingsReader,
  ) {}

  async plan(db: Tx, booking: ChangeBooking, request: PlanRequest): Promise<ReschedulePlan> {
    const startsAt = toDate(request.starts_at);
    const businessDate = businessDateOf(startsAt);
    const employeeId = request.booked_employee_id ?? booking.booked_employee_id;
    const location = request.location_type ?? booking.location_type;
    const mode = employeeId !== booking.booked_employee_id || location !== booking.location_type;

    const sent = this.classify(booking, request);
    const address = this.address(booking, request, location);

    // D5: the booking's own travel is reused while it stays HOME; a move to HOME reads the branch setting.
    const travel = await this.travel(booking, location);

    // D4: quote what the mode says — every item, or only the changed and added ones.
    const quoted = sent.flatMap((item, index) => (mode || item.kind !== 'kept' ? [index] : []));
    let problem: ProblemException | null = null;
    const priced = new Map<number, { price: Mmk; duration: number; buffer: number }>();
    let quoteFee: Mmk = 0n as Mmk;
    if (quoted.length > 0) {
      const quote = await this.pricing.quote(db, {
        branch_id: booking.branch_id,
        location_type: location,
        date: businessDate,
        employee_id: employeeId,
        items: quoted.map((index) => ({
          service_id: sent[index]?.service_id ?? '',
          service_variant_id: sent[index]?.service_variant_id ?? null,
        })),
      });
      quoteFee = quote.transport_fee;
      const refused = this.pricing.refusals(quote);
      const [first] = refused;
      if (first !== undefined) {
        problem = new ProblemException(first.code, 422, {
          errors: refused.map((item) => ({
            field: `items[${quoted[item.index] ?? item.index}].${item.field.split('.').pop() ?? 'service_id'}`,
            code: item.code,
          })),
        });
      }
      const snapshot = this.pricing.snapshot(quote);
      snapshot.items.forEach((item, position) => {
        const index = quoted[position];
        if (index !== undefined) {
          priced.set(index, {
            price: item.unit_price,
            duration: item.duration_minutes,
            buffer: item.buffer_minutes,
          });
        }
      });
    }

    const items: PlannedItem[] = sent.map((item, index) => {
      const fresh = priced.get(index);
      const snapshot = item.current;
      const price = fresh?.price ?? snapshot?.unit_price ?? (0n as Mmk);
      return {
        booking_item_id: item.booking_item_id,
        service_id: item.service_id,
        service_variant_id: item.service_variant_id,
        kind: item.kind,
        unit_price: price,
        duration_minutes: fresh?.duration ?? snapshot?.duration_minutes ?? 0,
        buffer_minutes: fresh?.buffer ?? snapshot?.buffer_minutes ?? 0,
        repriced: fresh !== undefined,
      };
    });
    const removed = booking.items
      .filter((item) => !sent.some((entry) => entry.booking_item_id === item.id))
      .map((item) => item.id);

    // D4: the transport fee is read again when the barber or the location changed, else the booking's own is kept.
    let fee: Mmk | null = null;
    if (location === LocationType.HOME)
      fee = mode ? quoteFee : (booking.transport_fee ?? (0n as Mmk));
    const times = BookingBlock.compute({ starts_at: startsAt, items, travel_minutes: travel });
    const oldTotal = totalOf(booking.items, booking.transport_fee);
    const newTotal = totalOf(items, fee);

    const priceReason: PriceReason = mode
      ? 'barber_or_location_changed'
      : items.some((item) => item.kind !== 'kept') || removed.length > 0
        ? 'items_changed'
        : 'time_only';

    // D6: the window, the closure, the barber and the slot all come out of one availability call.
    if (problem === null) {
      problem = await this.checkDay(db, booking, {
        mode,
        employeeId,
        location,
        travel,
        businessDate,
        startsAt,
        items,
      });
    }

    const noop =
      !mode &&
      removed.length === 0 &&
      items.length === booking.items.length &&
      items.every(
        (item, index) => item.kind === 'kept' && item.booking_item_id === booking.items[index]?.id,
      ) &&
      startsAt.getTime() === booking.starts_at.getTime() &&
      address.home_address === booking.home_address &&
      address.home_address_note === booking.home_address_note;

    return {
      booking,
      mode: mode ? 'all' : 'changed',
      employee_id: employeeId,
      location_type: location,
      home_address: address.home_address,
      home_address_note: address.home_address_note,
      transport_fee: fee,
      travel_minutes: travel,
      times,
      items,
      removed_item_ids: removed,
      old_total: oldTotal,
      new_total: newTotal,
      price_reason: priceReason,
      noop,
      problem,
    };
  }

  /** Design D3: each sent item against the booking's items — a foreign id is 404, an omitted `items` keeps everything. */
  private classify(booking: ChangeBooking, request: PlanRequest): SentItem[] {
    if (request.items === undefined) {
      return booking.items.map((item) => ({
        booking_item_id: item.id,
        service_id: item.service_id,
        service_variant_id: item.service_variant_id,
        kind: 'kept',
        current: item,
      }));
    }
    const byId = new Map(booking.items.map((item) => [item.id, item]));
    return request.items.map((sentItem, index): SentItem => {
      const variant = sentItem.service_variant_id ?? null;
      const id = sentItem.booking_item_id ?? null;
      if (id === null) {
        return {
          booking_item_id: null,
          service_id: sentItem.service_id,
          service_variant_id: variant,
          kind: 'added',
          current: null,
        };
      }
      const current = byId.get(id);
      if (current === undefined) {
        throw new ProblemException(ErrorCode.NOT_FOUND, 404, {
          errors: [{ field: `items[${index}].booking_item_id`, code: ErrorCode.NOT_FOUND }],
        });
      }
      const same =
        current.service_id === sentItem.service_id &&
        sameVariant(current.service_variant_id, variant);
      return {
        booking_item_id: id,
        service_id: sentItem.service_id,
        service_variant_id: variant,
        kind: same ? 'kept' : 'changed',
        current,
      };
    });
  }

  /** Design D5 and the location rules: a HOME booking needs an address (422), a shop booking carries none (400). */
  private address(
    booking: ChangeBooking,
    request: PlanRequest,
    location: number,
  ): { home_address: string | null; home_address_note: string | null } {
    if (location !== LocationType.HOME) {
      for (const member of ['home_address', 'home_address_note'] as const) {
        const value = request[member];
        if (value !== undefined && value !== null) {
          throw new ProblemException(ErrorCode.VALIDATION, 400, {
            errors: [{ field: member, code: 'custom' }],
          });
        }
      }
      return { home_address: null, home_address_note: null };
    }
    const wasHome = booking.location_type === LocationType.HOME;
    const homeAddress =
      request.home_address === undefined
        ? wasHome
          ? booking.home_address
          : null
        : request.home_address;
    const note =
      request.home_address_note === undefined
        ? wasHome
          ? booking.home_address_note
          : null
        : request.home_address_note;
    if (homeAddress === null || homeAddress.trim() === '') {
      throw new ProblemException(ErrorCode.HOME_ADDRESS_REQUIRED, 422, {
        errors: [{ field: 'home_address', code: ErrorCode.HOME_ADDRESS_REQUIRED }],
      });
    }
    return { home_address: homeAddress, home_address_note: note };
  }

  /** `starts_at − block_starts_at` of a booking that stays HOME; the branch setting when it moves to HOME; 0 at the shop. */
  private async travel(booking: ChangeBooking, location: number): Promise<number> {
    if (location !== LocationType.HOME) return 0;
    if (booking.location_type === LocationType.HOME) {
      return Math.round((booking.starts_at.getTime() - booking.block_starts_at.getTime()) / 60_000);
    }
    const settings = await this.settings.effective(
      ['home_service.travel_minutes'],
      booking.branch_id,
    );
    return settings['home_service.travel_minutes'];
  }

  /** Design D6: one `Availability.slots` call — kept items fixed at their snapshot, the others quoted. */
  private async checkDay(
    db: Tx,
    booking: ChangeBooking,
    input: {
      readonly mode: boolean;
      readonly employeeId: string;
      readonly location: number;
      readonly travel: number;
      readonly businessDate: BusinessDate;
      readonly startsAt: Date;
      readonly items: readonly PlannedItem[];
    },
  ): Promise<ProblemException | null> {
    const items = input.items.map((item): AvailabilityItem | FixedAvailabilityItem => {
      const base = { service_id: item.service_id, service_variant_id: item.service_variant_id };
      if (input.mode || item.kind !== 'kept') return base;
      return {
        ...base,
        fixed: { duration_minutes: item.duration_minutes, buffer_minutes: item.buffer_minutes },
      };
    });
    let day: AvailabilityDay;
    try {
      day = await this.availability.slots(db, {
        branch_id: booking.branch_id,
        location_type: input.location as LocationType,
        items,
        employee_ids: [input.employeeId],
        exclude_booking_id: booking.id,
        travel_minutes: input.travel,
        date: input.businessDate,
      });
    } catch (error) {
      // The window and the closure are the function's own 422s (design D6): the preview shows them, the confirm raises them.
      if (error instanceof ProblemException && UNAVAILABLE_STATUS.has(error.status)) return error;
      throw error;
    }
    const { unqualified } = day;
    if (unqualified !== undefined) {
      if (unqualified.reason !== 'not_eligible') {
        return new ProblemException(ErrorCode.NOT_ASSIGNED_TO_BRANCH, 422);
      }
      return new ProblemException(ErrorCode.NOT_ELIGIBLE, 422, {
        errors: (unqualified.item_indexes ?? []).map((index) => ({
          field: `items[${index}].service_id`,
          code: ErrorCode.NOT_ELIGIBLE,
        })),
      });
    }
    const offered = day.starts.map((start) => toMmtIso(start.starts_at));
    const wanted = toMmtIso(input.startsAt);
    if (offered.includes(wanted)) return null;
    return slotTakenProblem(NextFree.nearest(offered, wanted, 3));
  }
}

interface SentItem {
  readonly booking_item_id: string | null;
  readonly service_id: string;
  readonly service_variant_id: string | null;
  readonly kind: PlannedKind;
  /** The stored row of a kept or changed item — its snapshot. */
  readonly current: ChangeItem | null;
}
