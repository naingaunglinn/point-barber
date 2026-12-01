import { Injectable } from '@nestjs/common';
import { ErrorCode } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { Attendance, ShiftsRepository } from '../../scheduling/index.js';
import { Assignments, BranchCodes } from '../../people/index.js';

// The branch of a usage (add-stock-levels-usage design D9 · P6-RULE-06 · SL1 ★): the branch sent; else the
// branch of the caller's open attendance record; else the branch of today's shifts when they are all at one
// branch; else the only branch the caller is assigned to today; else 422 `branch_required` with the assigned
// branches in branch-code order. The `stock.usage` grant is checked on the result by the caller.

/** What `resolveUsageBranch` asks, one question per step; read only when the earlier steps found nothing. */
export interface UsageBranchSources {
  /** The branch of the caller's open attendance record. */
  openRecordBranch(): Promise<string | null>;
  /** The distinct branches of the caller's active shifts today. */
  shiftBranches(): Promise<readonly string[]>;
  /** The branches the caller is assigned to today, in branch-code order. */
  assignedBranches(): Promise<readonly string[]>;
}

export async function resolveUsageBranch(
  sent: string | null | undefined,
  sources: UsageBranchSources,
): Promise<string> {
  if (sent !== undefined && sent !== null) return sent;
  const clockedIn = await sources.openRecordBranch();
  if (clockedIn !== null) return clockedIn;
  const shifts = await sources.shiftBranches();
  const [onlyShift] = shifts;
  if (onlyShift !== undefined && shifts.length === 1) return onlyShift;
  const assigned = await sources.assignedBranches();
  const [onlyAssigned] = assigned;
  if (onlyAssigned !== undefined && assigned.length === 1) return onlyAssigned;
  throw new ProblemException(ErrorCode.BRANCH_REQUIRED, 422, {
    context: { branch_ids: [...assigned] },
  });
}

@Injectable()
export class UsageBranch {
  constructor(
    private readonly attendance: Attendance,
    private readonly shifts: ShiftsRepository,
    private readonly assignments: Assignments,
    private readonly branchCodes: BranchCodes,
  ) {}

  /** `branch_id` of the request, or the one the caller works at (D9). `today` is the Myanmar date. */
  resolve(
    db: Tx,
    query: {
      readonly employee_id: string;
      readonly branch_id?: string | null;
      readonly today: string;
    },
  ): Promise<string> {
    const { employee_id: employeeId, today } = query;
    return resolveUsageBranch(query.branch_id, {
      openRecordBranch: async () =>
        (await this.attendance.openRecordOf(db, employeeId))?.branch_id ?? null,
      shiftBranches: async () => {
        const rows = await this.shifts.activeShifts(db, {
          employee_ids: [employeeId],
          from: today,
          to: today,
        });
        return [...new Set(rows.map((row) => row.branch_id))];
      },
      assignedBranches: async () => {
        const periods = await this.assignments.assignmentsOf(db, employeeId, {
          from: today,
          to: today,
        });
        const coded = await Promise.all(
          [...new Set(periods.map((period) => period.branch_id))].map(async (id) => ({
            id,
            code: await this.branchCodes.codeOf(db, id),
          })),
        );
        return coded
          .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
          .map((row) => row.id);
      },
    });
  }
}
