import { Injectable } from '@nestjs/common';

// `/me.today_branch_id` (Part 1 §12 · add-foundation-auth-access design D13): the branch of the
// employee's shift today or of their open attendance record. add-attendance-clock replaces the
// implementation: `TodayBranchRegistry` answers null until scheduling registers its source (the
// same seam as `WebsiteShifts.use` — platform never imports scheduling).
export abstract class TodayBranch {
  abstract of(employeeId: string): Promise<string | null>;
}

@Injectable()
export class NoTodayBranch extends TodayBranch {
  override of(_employeeId: string): Promise<string | null> {
    return Promise.resolve(null);
  }
}

/**
 * The answer of `/me.today_branch_id`: whatever source a module registered with `use` (scheduling registers
 * `AttendanceTodayBranch` at start-up), else null (add-attendance-clock design D1 · AC1 ★).
 */
@Injectable()
export class TodayBranchRegistry extends TodayBranch {
  private source: TodayBranch = new NoTodayBranch();

  use(source: TodayBranch): void {
    this.source = source;
  }

  override of(employeeId: string): Promise<string | null> {
    return this.source.of(employeeId);
  }
}
