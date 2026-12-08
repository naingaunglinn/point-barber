import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { ShiftsRepository } from '../repositories/shifts.repository.js';

// The roster read other modules use (add-booking-calendar design D1 · task 2.1 — created here because #30 / #33
// export no equivalent; it wraps the one roster query of add-schedule-patterns): who is working at a branch.
@Injectable()
export class Roster {
  constructor(private readonly shifts: ShiftsRepository) {}

  /**
   * The ids of the employees with a non-archived shift at the branch on a date of `from` … `to` (Myanmar
   * dates, both inclusive); with `employee_id`, at most that one. One query.
   */
  async employeesWorking(
    db: Tx,
    query: {
      readonly branch_id: string;
      readonly from: string;
      readonly to: string;
      readonly employee_id?: string;
    },
  ): Promise<string[]> {
    const rows = await this.shifts.rosterShifts(db, {
      branch_ids: [query.branch_id],
      from: query.from,
      to: query.to,
      ...(query.employee_id === undefined ? {} : { employee_id: query.employee_id }),
    });
    return [...new Set(rows.map((row) => row.employee_id))];
  }
}
