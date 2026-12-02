import { Injectable } from '@nestjs/common';
import { todayMmt } from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { TodayBranch } from '../../platform/index.js';
import { AttendanceRepository } from '../repositories/attendance.repository.js';
import { ShiftsRepository } from '../repositories/shifts.repository.js';
import { blocksOf } from './work-blocks.js';

// `/me.today_branch_id` (P1.ME.01 · Part 1 §12 · AD-NAV-04 · AD-TODAY-03 · AC1 ★ · add-attendance-clock design
// D1): the branch of the open attendance record of today; else of the work block of today that is in progress
// or starts next; else of the last block of today; else null. An open record of an earlier date is stale and
// never names today's branch.
@Injectable()
export class AttendanceTodayBranch extends TodayBranch {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly records: AttendanceRepository,
    private readonly shifts: ShiftsRepository,
  ) {
    super();
  }

  override async of(employeeId: string): Promise<string | null> {
    const now = this.clock.now();
    const today = todayMmt(now);
    const open = await this.records.openOf(this.prisma, employeeId);
    if (open !== null && open.business_date === today) return open.branch_id;
    const blocks = blocksOf(
      await this.shifts.activeShifts(this.prisma, {
        employee_ids: [employeeId],
        from: today,
        to: today,
      }),
    );
    const current = blocks.find((block) => block.ends_at.getTime() > now.getTime());
    return (current ?? blocks.at(-1))?.branch_id ?? null;
  }
}
