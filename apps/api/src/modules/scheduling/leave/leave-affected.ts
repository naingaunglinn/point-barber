import { Injectable } from '@nestjs/common';
import { type LeaveAffectedBooking, plusDays } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { SettingsReader } from '../../platform/index.js';
import { BookingsOutsideShift } from '../bookings/bookings-outside-shift.js';
import { affectedBookings } from './affected-bookings.rule.js';
import { type CoveredLeave, coveredTime } from './leave-covered-time.rule.js';

// The bookings a leave falls on (P2-RULE-09 · P2.LV.09 · D-BKG-19 · add-leave-requests design D7): the BOOKED
// rows of the employee through the port `booking` implements — for the leave's dates and the day either side,
// so a block across midnight is found — over `coveredTime` at the cut-off in effect now. Read, never locked:
// nothing of this change writes `bookings`.

const CUTOFF = 'leave.half_day_cutoff_time';

/** The members of a leave this read needs. */
export interface AffectedLeave extends CoveredLeave {
  readonly employee_id: string;
}

@Injectable()
export class LeaveAffected {
  constructor(
    private readonly bookings: BookingsOutsideShift,
    private readonly settings: SettingsReader,
  ) {}

  /** `[]` for a REJECTED or CANCELLED leave, which covers no time (no query is made). */
  async of(db: Tx, leave: AffectedLeave): Promise<LeaveAffectedBooking[]> {
    const cutoff = (await this.settings.effective([CUTOFF]))[CUTOFF];
    const covered = coveredTime(leave, cutoff);
    if (covered.length === 0) return [];
    const dates: string[] = [];
    for (let date = plusDays(leave.start_date, -1); date <= plusDays(leave.end_date, 1); ) {
      dates.push(date);
      date = plusDays(date, 1);
    }
    const rows = await this.bookings.bookings.forEmployeeDates(db, {
      employee_id: leave.employee_id,
      dates,
    });
    return affectedBookings(rows, covered);
  }
}
