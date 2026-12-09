import { Injectable } from '@nestjs/common';
import {
  type PublicAvailabilityDatesDto,
  type PublicAvailabilitySlotsDto,
  type PublicBookingDto,
  type PublicCancelRequest,
  type PublicManageDatesQuery,
  type PublicManageSlotsQuery,
  type PublicReschedulePreviewDto,
  type PublicReschedulePreviewRequest,
  type PublicRescheduleRequest,
  BookingCancelActor,
  ErrorCode,
  toDate,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { Availability } from '../../scheduling/index.js';
import { Bookings } from '../bookings/bookings.js';
import { BookingCancel } from '../changes/booking-cancel.js';
import { type RescheduleInput, BookingReschedule } from '../changes/booking-reschedule.js';
import { type PlanRequest, ReschedulePlanner } from '../changes/reschedule-planner.js';
import { RescheduleReads } from '../changes/reschedule-reads.js';
import {
  type ChangeBooking,
  BookingChangesRepository,
} from '../repositories/booking-changes.repository.js';
import { ManageCutoff } from './manage-cutoff.js';
import { ManageLink } from './manage-link.js';
import { toPublicDatesDto, toPublicSlotsDto } from './public-availability-dto.js';
import { PublicBookingView } from './public-booking-view.js';
import { PublicLookups } from './public-lookups.js';
import { toPublicPreviewDto } from './public-reschedule-preview.js';

// `PublicManage` (add-public-booking-manage design D1 · D3 · P3.PUB.08 – 12 · P3-RULE-06 / 09 / 10 · owner MG-A): what the
// manage link does with its booking. The reads (P3.PUB.08 – 10) run on one `REPEATABLE READ READ ONLY` snapshot the
// caller opens; the order of their checks is the spec's: the token (404, one body for a malformed and an unknown one), the
// state (409 `invalid_transition` — before the cutoff), the cutoff (422 `change_cutoff_passed` — MG-A: the reads refuse
// too), the items cap (422 `too_many_services`), then #38's availability call or planner with this booking excluded, its
// kept items at their snapshot durations and its own travel. The answers hold no block or buffer member. The writes
// (P3.PUB.11 / 12) are #38's `BookingReschedule` and `BookingCancel` with actor CUSTOMER — design D3's lock order.

@Injectable()
export class PublicManage {
  constructor(
    private readonly link: ManageLink,
    private readonly changes: BookingChangesRepository,
    private readonly cutoff: ManageCutoff,
    private readonly reads: RescheduleReads,
    private readonly availability: Availability,
    private readonly lookups: PublicLookups,
    private readonly clock: Clock,
    private readonly planner: ReschedulePlanner,
    private readonly rescheduling: BookingReschedule,
    private readonly cancelling: BookingCancel,
    private readonly bookings: Bookings,
    private readonly view: PublicBookingView,
    private readonly runner: TransactionRunner,
  ) {}

  /** P3.PUB.08 — the date strip of the booking behind `token`. */
  async dates(
    db: Tx,
    token: string,
    query: PublicManageDatesQuery,
  ): Promise<PublicAvailabilityDatesDto> {
    const booking = await this.open(db, token, query);
    const days = await this.availability.dates(db, {
      ...this.reads.inputFor(booking, query),
      ...(query.from === undefined ? {} : { from: query.from }),
      ...(query.to === undefined ? {} : { to: query.to }),
    });
    return toPublicDatesDto(days);
  }

  /** P3.PUB.09 — the slots of one date of the booking behind `token`. */
  async slots(
    db: Tx,
    token: string,
    query: PublicManageSlotsQuery,
  ): Promise<PublicAvailabilitySlotsDto> {
    const booking = await this.open(db, token, query);
    const day = await this.availability.slots(db, {
      ...this.reads.inputFor(booking, query),
      date: query.date,
    });
    return toPublicSlotsDto(day);
  }

  /** P3.PUB.10 — #38's planner, read-only, in the public shape; the caller opens the `REPEATABLE READ READ ONLY` snapshot. */
  async preview(
    db: Tx,
    token: string,
    request: PublicReschedulePreviewRequest,
  ): Promise<PublicReschedulePreviewDto> {
    const booking = await this.open(db, token, { count: request.items?.length ?? 0 });
    if (
      request.expected_updated_at !== undefined &&
      toDate(request.expected_updated_at).getTime() !== booking.updated_at.getTime()
    ) {
      throw new ProblemException(ErrorCode.CONFLICT, 409);
    }
    return toPublicPreviewDto(await this.planner.plan(db, booking, toPlanRequest(request)));
  }

  /**
   * P3.PUB.11 — the transaction of design D3: the token and the items cap before it, then #38's reschedule with actor
   * CUSTOMER, which locks the booking (409 unless BOOKED), checks the cutoff under that lock (422), then the stale and
   * price checks, the write, the audit row (no actor), the event and the slot release. The answer is read after commit.
   */
  async reschedule(token: string, request: PublicRescheduleRequest): Promise<PublicBookingDto> {
    const id = await this.resolved(token, request.items?.length ?? 0);
    const minutes = await this.cutoff.minutes();
    const input: RescheduleInput = {
      ...toPlanRequest(request),
      expected_total_amount: request.expected_total_amount,
      ...(request.expected_updated_at === undefined
        ? {}
        : { expected_updated_at: request.expected_updated_at }),
    };
    await this.rescheduling.apply(id, input, {
      customer: true,
      check: (booking) => this.cutoff.assertOpen(booking, this.clock.now(), minutes),
      preview: toPublicPreviewDto,
    });
    return this.read(id);
  }

  /** P3.PUB.12 — #38's cancel with actor 1 CUSTOMER under the row lock, the cutoff checked between the lock and the cancel. */
  async cancel(token: string, request: PublicCancelRequest): Promise<PublicBookingDto> {
    const id = await this.resolved(token, 0);
    const minutes = await this.cutoff.minutes();
    await this.runner.run(async (tx) => {
      await this.bookings.lockBooked(tx, id);
      const booking = await this.changes.load(tx, id);
      if (booking === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      this.cutoff.assertOpen(booking, this.clock.now(), minutes);
      await this.cancelling.cancel(tx, id, {
        reason_id: request.reason_id,
        note: request.note,
        actor: BookingCancelActor.CUSTOMER,
      });
    });
    return this.read(id);
  }

  /** The booking behind the token, once it is BOOKED, before its cutoff and within the items cap (design D3 — reads). */
  private async open(
    db: Tx,
    token: string,
    query: {
      readonly keep?: readonly string[];
      readonly item?: readonly string[];
      readonly count?: number;
    },
  ): Promise<ChangeBooking> {
    const id = await this.link.resolve(db, token);
    const booking = await this.changes.load(db, id);
    if (booking === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    this.cutoff.assertOpen(booking, this.clock.now(), await this.cutoff.minutes());
    const count = query.count ?? (query.keep?.length ?? 0) + (query.item?.length ?? 0);
    await this.lookups.assertWithinCap(booking.branch_id, count);
    return booking;
  }

  /** Design D3 writes, step 1: the token (404) and the items cap (422), before any lock. */
  private resolved(token: string, items: number): Promise<string> {
    return this.runner.snapshot(async (db) => {
      const id = await this.link.resolve(db, token);
      const peeked = await this.bookings.peek(db, id);
      if (peeked === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      await this.lookups.assertWithinCap(peeked.branch_id, items);
      return id;
    });
  }

  private read(id: string): Promise<PublicBookingDto> {
    return this.runner.snapshot((db) => this.view.toDto(db, id, this.clock.now()));
  }
}

/** The planner's request from the link's: the barber is `employee_id` here, `booked_employee_id` in #38. */
function toPlanRequest(request: PublicReschedulePreviewRequest): PlanRequest {
  return {
    starts_at: request.starts_at,
    ...(request.employee_id === undefined ? {} : { booked_employee_id: request.employee_id }),
    ...(request.location_type === undefined ? {} : { location_type: request.location_type }),
    ...(request.home_address === undefined ? {} : { home_address: request.home_address }),
    ...(request.home_address_note === undefined
      ? {}
      : { home_address_note: request.home_address_note }),
    ...(request.items === undefined ? {} : { items: request.items }),
  };
}
