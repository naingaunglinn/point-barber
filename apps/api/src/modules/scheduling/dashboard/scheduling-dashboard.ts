import { Injectable } from '@nestjs/common';
import {
  APPROVAL_TYPE_GATES,
  DASHBOARD_CARD_GATES,
  LeaveStatus,
  toMmtIso,
} from '@point/shared';

import { PeopleDirectory } from '../../people/index.js';
import {
  type DashboardContext,
  type DashboardRegistry,
  branchesOf,
} from '../../platform/index.js';
import { AttendanceTodayBranch } from '../attendance/attendance-today-branch.js';
import { MyAttendance } from '../attendance/my-attendance.js';
import { blocksOf } from '../attendance/work-blocks.js';
import { AttendanceExceptionsRepository } from '../repositories/attendance-exceptions.repository.js';
import { LeavesRepository } from '../repositories/leaves.repository.js';
import { ShiftsRepository } from '../repositories/shifts.repository.js';

// What `scheduling` puts on the dashboards (add-dashboards tasks 2.1 · 2.2 · 2.3 · design D2): the caller's shifts,
// branch and clock for *My day* (#30 · #47), the leave card, the leave and attendance-exception approval types and
// the exceptions card (#32 · #48), and the caller's own pending leave requests. Each reads this module's own
// tables, inside the dashboard's snapshot, and registers at module start (the `reports` pattern: `platform` never
// imports `scheduling`).

const APPROVALS = '/approvals';

@Injectable()
export class SchedulingDashboard {
  constructor(
    private readonly directory: PeopleDirectory,
    private readonly leaves: LeavesRepository,
    private readonly exceptions: AttendanceExceptionsRepository,
    private readonly shifts: ShiftsRepository,
    private readonly myAttendance: MyAttendance,
    private readonly todayBranch: AttendanceTodayBranch,
  ) {}

  register(registry: DashboardRegistry): void {
    registry.registerCard({
      key: 'leave_pending',
      gate: DASHBOARD_CARD_GATES.leave_pending,
      // Every PENDING leave at the branches, the caller's own included (reading 11).
      count: (ctx, branchIds) => this.pendingLeave(ctx, branchIds),
      link: () => ({ path: APPROVALS, query: { tab: 'leave' } }),
    });
    registry.registerApproval({
      type: 'leave',
      gate: APPROVAL_TYPE_GATES.leave,
      // The leaves the caller may decide: PENDING at a branch of their `leave.approve`, never their own (422 `self_approval`).
      countDecidable: (ctx) =>
        this.pendingLeave(
          ctx,
          branchesOf(APPROVAL_TYPE_GATES.leave, ctx.grants, ctx.allBranchIds),
          ctx.employeeId,
        ),
      link: { path: APPROVALS, query: { tab: 'leave' } },
    });
    registry.registerCard({
      key: 'attendance_exceptions_open',
      gate: DASHBOARD_CARD_GATES.attendance_exceptions_open,
      count: (ctx, branchIds) => this.exceptions.countOpen(ctx.tx, branchIds),
      link: () => ({ path: APPROVALS, query: { tab: 'attendance' } }),
    });
    registry.registerApproval({
      type: 'attendance_exceptions',
      gate: APPROVAL_TYPE_GATES.attendance_exceptions,
      // OPEN exceptions at a branch of their `attendance.resolve`, never their own (owner C11).
      countDecidable: (ctx) =>
        this.exceptions.countOpen(
          ctx.tx,
          branchesOf(APPROVAL_TYPE_GATES.attendance_exceptions, ctx.grants, ctx.allBranchIds),
          ctx.employeeId,
        ),
      link: { path: APPROVALS, query: { tab: 'attendance' } },
    });
    registry.registerSection({
      name: 'scheduling',
      compute: async (ctx, date) => {
        const employeeId = ctx.employeeId;
        if (employeeId === undefined) return {};
        const blocks = blocksOf(
          await this.shifts.activeShifts(ctx.tx, {
            employee_ids: [employeeId],
            from: date,
            to: date,
          }),
        );
        const today = date === ctx.today;
        return {
          shifts_today: blocks.map((block) => ({
            branch_id: block.branch_id,
            starts_at: toMmtIso(block.starts_at),
            ends_at: toMmtIso(block.ends_at),
          })),
          // AD-NAV-04's default branch for today; another day shows the branch of its first block.
          branch_id: today
            ? await this.todayBranch.of(employeeId)
            : (blocks[0]?.branch_id ?? null),
          // The clock is a "now" value (reading 8).
          clock: today ? { ...(await this.myAttendance.status()) } : null,
          pending: {
            leave_requests: await this.leaves.countByStatus(
              ctx.tx,
              [employeeId],
              [LeaveStatus.PENDING],
            ),
          },
        };
      },
    });
  }

  private async pendingLeave(
    ctx: DashboardContext,
    branchIds: readonly string[],
    exceptEmployeeId?: string,
  ): Promise<number> {
    if (branchIds.length === 0) return 0;
    const assigned = await this.directory.employeesAssignedTo(ctx.tx, branchIds, ctx.today);
    const ids =
      exceptEmployeeId === undefined ? assigned : assigned.filter((id) => id !== exceptEmployeeId);
    return this.leaves.countByStatus(ctx.tx, ids, [LeaveStatus.PENDING]);
  }
}
