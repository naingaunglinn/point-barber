import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { PeopleDirectory } from '../../people/index.js';
import { Notifications, RecipientDirectory } from '../../platform/index.js';

// `AlarmRecipients.forBooking` (add-booking-noshow design D1 · D7 · task 4.1 · owner #2 · P3-RULE-08 · P8-RULE-02): who gets
// the no-show alarm of a booking — the booked barber's user and the managers of the branch on the booking's date
// (#18's rule-2 resolver `Notifications.branchManagers` with the related code `booking.update`: branch-scope holders whose
// assignment lists the branch, company-scope holders with an open `employee_branches` row for the branch on that date, who
// can sign in). This change writes no recipient query of its own. The barber's user is kept only when it can sign in
// (`users.status` ACTIVE or INVITED and `employees.status` ACTIVE — D-DB-03, the same test #18 applies). Each user once.

/** The related code of the rule-2 resolver (the permission that makes a manager of a booking). */
export const NOSHOW_RELATED_CODE = 'booking.update';

/** What the resolver needs of a booking row. */
export interface AlarmBooking {
  readonly branch_id: string;
  readonly booked_employee_id: string;
  /** The Myanmar calendar date of `starts_at` (D-PLT-15). */
  readonly business_date: string;
}

@Injectable()
export class AlarmRecipients {
  constructor(
    private readonly notifications: Notifications,
    private readonly people: PeopleDirectory,
    private readonly directory: RecipientDirectory,
  ) {}

  /** User ids, the booked barber first, then the managers; distinct. */
  async forBooking(db: Tx, booking: AlarmBooking): Promise<string[]> {
    const managers = await this.notifications.branchManagers(db, {
      related_code: NOSHOW_RELATED_CODE,
      branch_id: booking.branch_id,
      on_date: booking.business_date,
    });
    const barberUser = await this.people.userIdOfEmployee(db, booking.booked_employee_id);
    const barber =
      barberUser === null ? [] : await this.directory.get().signInEligible(db, [barberUser]);
    return [...new Set([...barber, ...managers])];
  }
}
