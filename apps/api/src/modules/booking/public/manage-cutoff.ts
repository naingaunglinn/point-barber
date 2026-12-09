import { Injectable } from '@nestjs/common';
import { BookingStatus, ErrorCode } from '@point/shared';

import { ProblemException } from '../../../common/http/problem.exception.js';
import { SettingsReader } from '../../platform/index.js';

// `ManageCutoff` (add-public-booking-manage design D1 · D3 · P3-RULE-10 · D-BKG-12 · owner #1 · owner MG-A): the one test
// of the customer's change cutoff. A booking can be changed through its link while it is BOOKED and the clock has not
// reached `starts_at` minus `booking.customer_change_cutoff_minutes` (default 120) — `now < deadline`, so the deadline
// instant itself is closed. The instants are absolute (`Date` in milliseconds), so a deadline that falls on the previous
// Myanmar calendar date (a 12:30 AM booking, 120 minutes) is the same arithmetic and needs no `business_date`.
// `PublicBookingView` computes `can_change` and `change_deadline_at` through it, and the manage endpoints call
// `assertOpen` — under the booking's row lock for the writes. The staff endpoints of #38 never call it (D-BKG-12).

/** What the cutoff reads of a booking: its status and its current `starts_at`. */
export interface CutoffBooking {
  readonly status: number;
  readonly starts_at: Date;
}

const MINUTE_MS = 60_000;

@Injectable()
export class ManageCutoff {
  constructor(private readonly settings: SettingsReader) {}

  /** `booking.customer_change_cutoff_minutes` (company setting; default 120). */
  async minutes(): Promise<number> {
    const { 'booking.customer_change_cutoff_minutes': minutes } = await this.settings.effective([
      'booking.customer_change_cutoff_minutes',
    ]);
    return minutes;
  }

  /** The instant from which the link no longer changes the booking: `starts_at` minus the cutoff. */
  deadline(startsAt: Date, cutoffMinutes: number): Date {
    return new Date(startsAt.getTime() - cutoffMinutes * MINUTE_MS);
  }

  /** True while the booking is BOOKED and `now` is before its deadline. */
  isOpen(booking: CutoffBooking, now: Date, cutoffMinutes: number): boolean {
    return (
      booking.status === BookingStatus.BOOKED &&
      now.getTime() < this.deadline(booking.starts_at, cutoffMinutes).getTime()
    );
  }

  /**
   * The state comes first: a booking that is not BOOKED is 409 `invalid_transition` (with its status, as
   * `Bookings.lockBooked`), a BOOKED one past its deadline 422 `change_cutoff_passed`.
   */
  assertOpen(booking: CutoffBooking, now: Date, cutoffMinutes: number): void {
    if (booking.status !== BookingStatus.BOOKED) {
      throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409, {
        context: { status: booking.status },
      });
    }
    if (!this.isOpen(booking, now, cutoffMinutes)) {
      throw new ProblemException(ErrorCode.CHANGE_CUTOFF_PASSED, 422);
    }
  }
}
