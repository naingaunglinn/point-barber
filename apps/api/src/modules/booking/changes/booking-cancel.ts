import { Injectable } from '@nestjs/common';
import { type BookingDto, BookingCancelActor, ErrorCode } from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { PeopleDirectory } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import { bookingCancelledEvent } from '../bookings/booking-events.js';
import { BookingView } from '../bookings/booking-view.js';
import { Bookings } from '../bookings/bookings.js';
import { CancelReasons } from '../cancel-reasons/cancel-reasons.js';
import { BookingChangesRepository } from '../repositories/booking-changes.repository.js';
import { SlotRelease } from './slot-release.js';

// `BookingCancel.cancel` — P3.BKG.09 (add-booking-reschedule-cancel design D8 · D9 · D10 · P3-RULE-07 / 09 / 13 · D-BKG-14 /
// 16): one transaction — the booking row lock first (`Bookings.lockBooked`: 409 `invalid_transition` unless BOOKED), the
// reason (`CancelReasons.usable`: 422 `reason_not_allowed`), the note rule (400 `reason_required`), the cancel fields,
// the audit row, the release of the block and the `booking.cancelled` event. A cancel is final: nothing sets BOOKED again.

export const BOOKING_CANCEL = 'booking.cancel';

export interface CancelInput {
  readonly reason_id: string;
  readonly note?: string | null | undefined;
  readonly actor: number;
  /** The cancelling user; null for a SYSTEM or CUSTOMER actor. The request's signed-in user when absent and the actor is STAFF. */
  readonly user_id?: string | null;
  /** A job's own audit row (the no-show cancel of #39): `Audit.emitSystem` with this action instead of `booking.cancel`. */
  readonly audit?: { readonly action: string; readonly source: 'system' };
}

@Injectable()
export class BookingCancel {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly clock: Clock,
    private readonly bookings: Bookings,
    private readonly changes: BookingChangesRepository,
    private readonly reasons: CancelReasons,
    private readonly view: BookingView,
    private readonly audit: Audit,
    private readonly release: SlotRelease,
    private readonly events: DomainEvents,
    private readonly directory: PeopleDirectory,
  ) {}

  /** The route's entry: its own transaction. */
  cancelBooking(id: string, input: CancelInput): Promise<BookingDto> {
    return this.runner.run((tx) => this.cancel(tx, id, input));
  }

  /** The service entry for a caller that has its own transaction (#39, #64). */
  async cancel(tx: Tx, id: string, input: CancelInput): Promise<BookingDto> {
    await this.bookings.lockBooked(tx, id);
    const booking = await this.changes.load(tx, id);
    if (booking === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    const reason = await this.reasons.usable(tx, input.reason_id, { actor: input.actor });
    const note = input.note === undefined || input.note === null ? null : input.note;
    if (reason.requires_note && (note === null || note.trim() === '')) {
      throw new ProblemException(ErrorCode.REASON_REQUIRED, 400, {
        errors: [{ field: 'note', code: ErrorCode.REASON_REQUIRED }],
      });
    }
    const userId =
      input.user_id === undefined
        ? input.actor === BookingCancelActor.STAFF
          ? (RequestContext.current()?.user_id ?? null)
          : null
        : input.user_id;
    await this.changes.markCancelled(
      tx,
      id,
      { reason_id: reason.id, note, actor: input.actor, user_id: userId },
      this.clock.now(),
    );
    // Recorded reading 10 (API-AUD-01 "including `reason`"): the reason's `name_mm`, then " · " and the note when one is given.
    const event = {
      action: input.audit?.action ?? BOOKING_CANCEL,
      entity_type: 'bookings',
      entity_id: id,
      branch_id: booking.branch_id,
      reason: note === null ? reason.name_mm : `${reason.name_mm} · ${note}`,
      after: {
        cancel_reason_id: reason.id,
        system_code: reason.system_code,
        note,
        cancelled_by_actor: input.actor,
      },
    };
    if (input.audit?.source === 'system') this.audit.emitSystem(event);
    else await this.audit.emit(event);
    this.release.collect({
      branch_id: booking.branch_id,
      employee_id: booking.booked_employee_id,
      block: { starts_at: booking.block_starts_at, ends_at: booking.block_ends_at },
    });
    this.events.collect(
      bookingCancelledEvent(
        booking,
        { actor: input.actor, reason_system_code: reason.system_code },
        userId,
        await this.directory.userIdOfEmployee(tx, booking.booked_employee_id),
      ),
    );
    return this.view.toDto(tx, id);
  }
}
