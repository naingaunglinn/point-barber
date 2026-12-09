import { Injectable } from '@nestjs/common';
import {
  type LeaveBlock,
  type Roster,
  type RosterQuery,
  type Shift,
  toMmtIso,
  toMmtIsoMillis,
} from '@point/shared';

import { type ReadScope, inReadScope } from '../../../common/access/read-scope.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { Assignments } from '../../people/index.js';
import { BranchClosures, SettingsReader } from '../../platform/index.js';
import { LeavesRepository } from '../repositories/leaves.repository.js';
import {
  type RosterShiftRow,
  SHIFT_SOURCE,
  ShiftsRepository,
} from '../repositories/shifts.repository.js';
import { leaveBlocks } from './leave-blocks.js';

// The roster reads of P2.SHF.01 / 02 (add-schedule-patterns design D7 · AD-CAL-03 · D-WEB-04): the active
// shifts of a period from `ShiftsRepository.rosterShifts` (one query) and the closures of the branches of
// those shifts from one `BranchClosures.onDates` call — already one entry per closed date; `leaves` from
// one `LeavesRepository.blocksFor` query and `leaveInterval` per covered date (add-schedule-roster design
// D9 — a block of a branch read only for an employee with an assignment of the branch on that date).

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
  // The grid echoes this as `expected_updated_at`, which the write compares to the millisecond (API-IDEM-04).
  updated_at: toMmtIsoMillis(row.updated_at),
});

@Injectable()
export class RosterReader {
  constructor(
    private readonly shifts: ShiftsRepository,
    private readonly closures: BranchClosures,
    private readonly leaves: LeavesRepository,
    private readonly assignments: Assignments,
    private readonly settings: SettingsReader,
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
    const leaves = await this.leavesOf(db, { branchId, employeeId, from, to });
    return this.withClosures(
      items,
      branchId === undefined ? undefined : [branchId],
      from,
      to,
      leaves,
    );
  }

  /** P2.SHF.02 — the caller's own shifts at every branch, none redacted. */
  async readOwn(db: Tx, employeeId: string, query: RosterQuery): Promise<Roster> {
    const rows = await this.shifts.rosterShifts(db, {
      employee_id: employeeId,
      from: query.from,
      to: query.to,
    });
    const leaves = await this.leavesOf(db, {
      employeeId,
      from: query.from,
      to: query.to,
    });
    return this.withClosures(
      rows.map((row) => shiftOf(row, false)),
      undefined,
      query.from,
      query.to,
      leaves,
    );
  }

  /**
   * The leave blocks of the read (D9): for `employee_id` that employee's; else for `branch_id` those of the
   * employees assigned there on the date; a read with neither filter lists none.
   */
  private async leavesOf(
    db: Tx,
    key: {
      readonly branchId?: string | undefined;
      readonly employeeId?: string | undefined;
      readonly from: string;
      readonly to: string;
    },
  ): Promise<LeaveBlock[]> {
    const range = { from: key.from, to: key.to };
    if (key.employeeId === undefined && key.branchId === undefined) return [];
    const cutoff = (await this.settings.effective(['leave.half_day_cutoff_time']))[
      'leave.half_day_cutoff_time'
    ];
    if (key.employeeId !== undefined) {
      const rows = await this.leaves.blocksFor(db, { employee_ids: [key.employeeId], ...range });
      return leaveBlocks(rows, range, cutoff);
    }
    if (key.branchId === undefined) return [];
    const periods = await this.assignments.periodsAt(db, { branch_id: key.branchId, ...range });
    const rows = await this.leaves.blocksFor(db, {
      employee_ids: [...new Set(periods.map((period) => period.employee_id))],
      ...range,
    });
    return leaveBlocks(rows, range, cutoff, (employeeId, date) =>
      periods.some(
        (period) =>
          period.employee_id === employeeId &&
          period.effective_from <= date &&
          (period.effective_to === null || date <= period.effective_to),
      ),
    );
  }

  private async withClosures(
    items: Shift[],
    branchIds: readonly string[] | undefined,
    from: string,
    to: string,
    leaves: LeaveBlock[],
  ): Promise<Roster> {
    const ids = branchIds ?? [...new Set(items.map((item) => item.branch_id))];
    return {
      items,
      leaves,
      closures: await this.closures.onDates({ branch_ids: ids, from, to }),
    };
  }
}
