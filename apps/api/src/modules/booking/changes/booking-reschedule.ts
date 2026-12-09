import { Injectable } from '@nestjs/common';
import {
  type BookingDto,
  type RescheduleRequest,
  ErrorCode,
  moneyFromWire,
  moneyToWire,
  toDate,
  toMmtIso,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { isBookingOverlap } from '../../../common/database/errors.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { PeopleDirectory } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import { bookingRescheduledEvent } from '../bookings/booking-events.js';
import { BookingView } from '../bookings/booking-view.js';
import { slotTakenProblem } from '../bookings/booking-create.js';
import { Bookings } from '../bookings/bookings.js';
import {
  type ChangeBooking,
  BookingChangesRepository,
} from '../repositories/booking-changes.repository.js';
import { type ReschedulePlan, ReschedulePlanner } from './reschedule-planner.js';
import { toPreviewDto } from './reschedule-preview.js';
import { SlotRelease } from './slot-release.js';

// `BookingReschedule.apply` — P3.BKG.08 (add-booking-reschedule-cancel design D7 · D9 · D10 · P3-RULE-06 / 09 · API-IDEM-04 /
// 06 · owner A2): one `TransactionRunner.run` (READ COMMITTED) in which the text order is the lock order — the booking
// row first (`Bookings.lockBooked`), then the stale check, the plan, the price check, the no-op check, the writes, the
// audit row, the release of the old block and the `booking.updated` event. Nothing is audited, released or raised on a
// no-op or a rollback. A lost race on the DB exclusion `bookings_no_overlap` answers 409 `slot_taken` from a fresh read.

export const BOOKING_RESCHEDULE = 'booking.reschedule';

/** The answer of the confirm: the booking and the (always empty) warnings — no warning code is defined (P3.BKG.08). */
/** The staff `RescheduleRequest`, or the manage link's mapped one, whose `expected_updated_at` is optional (P3.PUB.11). */
export type RescheduleInput = Omit<RescheduleRequest, 'expected_updated_at'> & {
  readonly expected_updated_at?: string | undefined;
};

/**
 * How the caller differs from the staff route (add-public-booking-manage design D3 · proposal readings 3 / 5 / 6): the
 * manage link's actor is CUSTOMER with no user — no signed-in caller is needed, the audit row and the event carry a null
 * actor — and it checks the cutoff under the row lock, before the stale check, and shows the public preview shape.
 */
export interface RescheduleVia {
  readonly customer: boolean;
  /** Runs once the booking is locked (BOOKED) and loaded; a throw rolls the reschedule back. */
  readonly check?: (booking: ChangeBooking) => void;
  /** The shape of `context.preview` of a 409 `price_changed`; the staff preview when absent. */
  readonly preview?: (plan: ReschedulePlan) => unknown;
}

const STAFF: RescheduleVia = { customer: false };

export interface Rescheduled {
  readonly booking: BookingDto;
  readonly warnings: readonly never[];
}

@Injectable()
export class BookingReschedule {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly clock: Clock,
    private readonly bookings: Bookings,
    private readonly changes: BookingChangesRepository,
    private readonly planner: ReschedulePlanner,
    private readonly view: BookingView,
    private readonly audit: Audit,
    private readonly release: SlotRelease,
    private readonly events: DomainEvents,
    private readonly directory: PeopleDirectory,
  ) {}

  async apply(id: string, body: RescheduleInput, via: RescheduleVia = STAFF): Promise<Rescheduled> {
    try {
      return await this.runner.run((tx) => this.run(tx, id, body, via));
    } catch (error) {
      if (!isBookingOverlap(error)) throw error;
      throw await this.slotTaken(id, body);
    }
  }

  private async run(
    tx: Tx,
    id: string,
    body: RescheduleInput,
    via: RescheduleVia,
  ): Promise<Rescheduled> {
    const actorUserId = via.customer ? null : (RequestContext.current()?.user_id ?? undefined);
    if (actorUserId === undefined) throw new Error('BookingReschedule: no signed-in caller');
    await this.bookings.lockBooked(tx, id);
    const booking = await this.changes.load(tx, id);
    if (booking === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    via.check?.(booking);
    if (
      body.expected_updated_at !== undefined &&
      toDate(body.expected_updated_at).getTime() !== booking.updated_at.getTime()
    ) {
      throw new ProblemException(ErrorCode.CONFLICT, 409);
    }
    const plan = await this.planner.plan(tx, booking, body);
    if (plan.problem !== null) throw plan.problem;
    if (
      body.expected_total_amount !== undefined &&
      body.expected_total_amount !== null &&
      moneyFromWire(body.expected_total_amount) !== plan.new_total
    ) {
      throw new ProblemException(ErrorCode.PRICE_CHANGED, 409, {
        context: { preview: (via.preview ?? toPreviewDto)(plan) },
      });
    }
    if (plan.noop) {
      this.audit.skip();
      return { booking: await this.view.toDto(tx, id), warnings: [] };
    }

    const at = this.clock.now();
    await this.changes.applyReschedule(
      tx,
      {
        id,
        employee_id: plan.employee_id,
        location_type: plan.location_type,
        home_address: plan.home_address,
        home_address_note: plan.home_address_note,
        transport_fee: plan.transport_fee,
        starts_at: plan.times.starts_at,
        ends_at: plan.times.ends_at,
        block_starts_at: plan.times.block_starts_at,
        block_ends_at: plan.times.block_ends_at,
        business_date: plan.times.business_date,
        items: plan.items.map((item, index) => ({
          id: item.booking_item_id ?? uuidV7(at.getTime() + index),
          existing: item.booking_item_id !== null,
          sort_order: index + 1,
          service_id: item.service_id,
          service_variant_id: item.service_variant_id,
          unit_price: item.unit_price,
          duration_minutes: item.duration_minutes,
          buffer_minutes: item.buffer_minutes,
        })),
        removed_item_ids: plan.removed_item_ids,
      },
      at,
    );
    const stored = await this.changes.load(tx, id);
    await this.audit.emit({
      action: BOOKING_RESCHEDULE,
      entity_type: 'bookings',
      entity_id: id,
      branch_id: booking.branch_id,
      before: snapshotOf(booking),
      after: snapshotOf(stored ?? booking),
    });
    this.release.collect({
      branch_id: booking.branch_id,
      employee_id: booking.booked_employee_id,
      block: { starts_at: booking.block_starts_at, ends_at: booking.block_ends_at },
    });
    await this.collectUpdated(tx, booking, plan, actorUserId);
    return { booking: await this.view.toDto(tx, id), warnings: [] };
  }

  private async collectUpdated(
    tx: Tx,
    booking: ChangeBooking,
    plan: ReschedulePlan,
    actorUserId: string | null,
  ): Promise<void> {
    const oldUser = await this.directory.userIdOfEmployee(tx, booking.booked_employee_id);
    const newUser =
      plan.employee_id === booking.booked_employee_id
        ? oldUser
        : await this.directory.userIdOfEmployee(tx, plan.employee_id);
    this.events.collect(
      bookingRescheduledEvent(
        {
          id: booking.id,
          branch_id: booking.branch_id,
          booked_employee_id: plan.employee_id,
          starts_at: plan.times.starts_at,
          ends_at: plan.times.ends_at,
          status: booking.status,
          channel: booking.channel,
          location_type: plan.location_type,
        },
        { employee_id: booking.booked_employee_id, starts_at: booking.starts_at },
        actorUserId,
        [oldUser, newUser],
      ),
    );
  }

  /** The exclusion refused a write the plan had allowed: say so with the nearest free times of a fresh read. */
  private async slotTaken(id: string, body: RescheduleInput): Promise<ProblemException> {
    const fresh = await this.runner.snapshot(async (db) => {
      const booking = await this.changes.load(db, id);
      if (booking === null) return null;
      return (await this.planner.plan(db, booking, body)).problem;
    });
    return fresh?.code === ErrorCode.SLOT_TAKEN ? fresh : slotTakenProblem([]);
  }
}

/** The audit image of design D10: time, block, barber, location, address, fee and every item — amounts as wire integers. */
function snapshotOf(booking: ChangeBooking): Record<string, unknown> {
  return {
    starts_at: toMmtIso(booking.starts_at),
    ends_at: toMmtIso(booking.ends_at),
    block_starts_at: toMmtIso(booking.block_starts_at),
    block_ends_at: toMmtIso(booking.block_ends_at),
    booked_employee_id: booking.booked_employee_id,
    location_type: booking.location_type,
    home_address: booking.home_address,
    home_address_note: booking.home_address_note,
    transport_fee_amount:
      booking.transport_fee === null ? null : moneyToWire(booking.transport_fee),
    items: booking.items.map((item) => ({
      id: item.id,
      service_id: item.service_id,
      service_variant_id: item.service_variant_id,
      sort_order: item.sort_order,
      unit_price_amount: moneyToWire(item.unit_price),
      duration_minutes: item.duration_minutes,
      buffer_minutes: item.buffer_minutes,
    })),
  };
}
