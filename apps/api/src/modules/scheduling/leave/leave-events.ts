import { Injectable } from '@nestjs/common';
import { branchRoom, todayMmt, userRoom } from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { PeopleDirectory } from '../../people/index.js';

// The realtime events of a leave write (add-leave-requests design D9 · Part 2 §13 · API-RT-01 / 02 · RT-11 = B):
// collected inside the write's transaction, after its last write, and delivered after the commit — a refusal, a
// repeat and a rollback never reach the sockets. `data` holds ids, the status and the dates only (no note, no
// reason, no amount); `rooms` is a top-level member: `branch:<id>` for every branch of the employee's assignments
// active today and `user:<the employee's user>` (never the employee id).

export const LEAVE_EVENT = {
  requested: 'leave.requested',
  decided: 'leave.decided',
  cancelled: 'leave.cancelled',
} as const;

export interface LeaveFacts {
  readonly id: string;
  readonly employee_id: string;
  readonly status: number;
  readonly start_date: string;
  readonly end_date: string;
}

@Injectable()
export class LeaveEvents {
  constructor(
    private readonly events: DomainEvents,
    private readonly directory: PeopleDirectory,
    private readonly clock: Clock,
  ) {}

  async collect(tx: Tx, name: (typeof LEAVE_EVENT)[keyof typeof LEAVE_EVENT], leave: LeaveFacts) {
    const branches = await this.directory.activeBranchIds(
      leave.employee_id,
      todayMmt(this.clock.now()),
    );
    const user = await this.directory.userIdOfEmployee(tx, leave.employee_id);
    this.events.collect({
      name,
      payload: {
        leave_id: leave.id,
        employee_id: leave.employee_id,
        status: leave.status,
        start_date: leave.start_date,
        end_date: leave.end_date,
      },
      rooms: [...branches.map(branchRoom), ...(user === null ? [] : [userRoom(user)])],
    });
  }
}
