import { Injectable } from '@nestjs/common';
import { type Roster, type RosterQuery, type Shift, toMmtIso } from '@point/shared';

import { type ReadScope, inReadScope } from '../../../common/access/read-scope.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { BranchClosures } from '../../platform/index.js';
import {
  type RosterShiftRow,
  SHIFT_SOURCE,
  ShiftsRepository,
} from '../repositories/shifts.repository.js';

// The roster reads of P2.SHF.01 / 02 (add-schedule-patterns design D7 · AD-CAL-03 · D-WEB-04): the active
// shifts of a period from `ShiftsRepository.rosterShifts` (one query) and the closures of the branches of
// those shifts from one `BranchClosures.onDates` call — already one entry per closed date. `leaves` stays
// [] until add-schedule-roster fills it (reading 12).

const EMPTY: Roster = { items: [], leaves: [], closures: [] };

const shiftOf = (row: RosterShiftRow, redacted: boolean): Shift => ({
  id: row.id,
  employee_id: row.employee_id,
  branch_id: row.branch_id,
  shift_date: row.shift_date,
  starts_at: toMmtIso(row.starts_at),
  ends_at: toMmtIso(row.ends_at),
  source: row.source === SHIFT_SOURCE.MANUAL ? SHIFT_SOURCE.MANUAL : SHIFT_SOURCE.PATTERN,
  // A branch outside the caller's read scope shows its times only (AD-CAL-03).
  schedule_pattern_id: redacted ? null : row.schedule_pattern_id,
  ...(redacted ? { redacted: true } : {}),
  updated_at: toMmtIso(row.updated_at),
});

@Injectable()
export class RosterReader {
  constructor(
    private readonly shifts: ShiftsRepository,
    private readonly closures: BranchClosures,
  ) {}

  /**
   * P2.SHF.01 — `branch_id` (a branch outside the read scope gives nothing), or `employee_id` alone (the
   * employee at every branch, branches outside the read scope redacted), or the shifts of every branch
   * in the caller's read scope.
   */
  async read(db: Tx, query: RosterQuery, scope: ReadScope): Promise<Roster> {
    const { branch_id: branchId, employee_id: employeeId, from, to } = query;
    if (branchId !== undefined && !inReadScope(scope, branchId)) return EMPTY;
    const rows = await this.shifts.rosterShifts(db, {
      from,
      to,
      ...(employeeId === undefined ? {} : { employee_id: employeeId }),
      ...(branchId !== undefined
        ? { branch_ids: [branchId] }
        : employeeId !== undefined || scope === 'all'
          ? {}
          : { branch_ids: scope }),
    });
    const items = rows.map((row) => shiftOf(row, !inReadScope(scope, row.branch_id)));
    return this.withClosures(items, branchId === undefined ? undefined : [branchId], from, to);
  }

  /** P2.SHF.02 — the caller's own shifts at every branch, none redacted. */
  async readOwn(db: Tx, employeeId: string, query: RosterQuery): Promise<Roster> {
    const rows = await this.shifts.rosterShifts(db, {
      employee_id: employeeId,
      from: query.from,
      to: query.to,
    });
    return this.withClosures(
      rows.map((row) => shiftOf(row, false)),
      undefined,
      query.from,
      query.to,
    );
  }

  private async withClosures(
    items: Shift[],
    branchIds: readonly string[] | undefined,
    from: string,
    to: string,
  ): Promise<Roster> {
    const ids = branchIds ?? [...new Set(items.map((item) => item.branch_id))];
    return {
      items,
      leaves: [],
      closures: await this.closures.onDates({ branch_ids: ids, from, to }),
    };
  }
}
