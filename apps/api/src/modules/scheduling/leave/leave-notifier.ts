import { Inject, Injectable } from '@nestjs/common';
import { type Leave, todayMmt } from '@point/shared';
import type { Logger } from 'pino';

import { Clock } from '../../../common/clock/clock.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { PeopleDirectory } from '../../people/index.js';
import { Notifications } from '../../platform/index.js';
import { approverRecipients } from './leave-recipients.js';

// The in-app notifications of a leave write (add-leave-requests design D9 · Part 2 §13 · Part 8 §15 · P8-RULE-02 ·
// D-NTF-01 · D-LV-02). Sent after the commit, best effort: a failure is logged and never changes the answer or the
// leave. `leave.requested` and a cancel by the employee go to the approvers (rule 2, `leave.approve` over every
// branch of the employee's active assignments, minus the employee); a decision, and a cancel by someone else, go to
// the employee. The actor is removed by `exclude_actor`; only users who can sign in receive a row (the resolver).

export const LEAVE_REQUESTED = 'leave.requested';
export const LEAVE_DECIDED = 'leave.decided';
export const LEAVE_CANCELLED = 'leave.cancelled';
const APPROVE = 'leave.approve';

/** What the notifier needs of the caller: their user and their own employee. */
export interface NotifyActor {
  readonly user_id: string;
  readonly employee_id: string;
}

@Injectable()
export class LeaveNotifier {
  constructor(
    private readonly notifications: Notifications,
    private readonly directory: PeopleDirectory,
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  /** A new request: the approvers of the employee's branches. */
  requested(leave: Leave, actor: NotifyActor): Promise<void> {
    return this.send(LEAVE_REQUESTED, leave, actor, (employeeUser) =>
      this.approvers(leave, employeeUser, actor),
    );
  }

  /** An approve or a reject: the employee. */
  decided(leave: Leave, actor: NotifyActor): Promise<void> {
    return this.send(LEAVE_DECIDED, leave, actor, (employeeUser) => [employeeUser]);
  }

  /** A cancel: the approvers when the employee cancels, the employee when someone else does. */
  cancelled(leave: Leave, actor: NotifyActor): Promise<void> {
    return this.send(LEAVE_CANCELLED, leave, actor, (employeeUser) =>
      actor.employee_id === leave.employee.id
        ? this.approvers(leave, employeeUser, actor)
        : [employeeUser],
    );
  }

  /** Rule 2 over every branch of the assignments active today, the employee's own user left out. */
  private async approvers(
    leave: Leave,
    employeeUser: string,
    actor: NotifyActor,
  ): Promise<string[]> {
    const today = todayMmt(this.clock.now());
    const branches = await this.directory.activeBranchIds(leave.employee.id, today);
    const perBranch: string[][] = [];
    for (const branch_id of branches) {
      perBranch.push(
        await this.notifications.branchManagers(this.prisma, {
          related_code: APPROVE,
          branch_id,
          on_date: today,
        }),
      );
    }
    return approverRecipients(perBranch, employeeUser, actor.user_id);
  }

  private async send(
    code: string,
    leave: Leave,
    actor: NotifyActor,
    recipientsOf: (employeeUser: string) => string[] | Promise<string[]>,
  ): Promise<void> {
    try {
      const employeeUser = await this.directory.userIdOfEmployee(this.prisma, leave.employee.id);
      if (employeeUser === null) return;
      const recipients = await recipientsOf(employeeUser);
      if (recipients.length === 0) return;
      await this.notifications.emit(code, {
        branch_id: await this.directory.primaryBranchId(leave.employee.id),
        entity_type: 'leaves',
        entity_id: leave.id,
        payload: {
          leave_id: leave.id,
          employee_id: leave.employee.id,
          start_date: leave.start_date,
          end_date: leave.end_date,
          day_portion: leave.day_portion,
          status: leave.status,
          // The notification text names the employee (`notification.leave.*` — design D9 + employee_name, lead
          // L1 09/Dec/2026): the master name, as `booking.new` carries `customer_name`. The realtime event stays
          // ids and status only (RT-11 = B).
          employee_name: leave.employee.name_mm,
        },
        link_params: { leave_id: leave.id },
        recipients,
        actor_user_id: actor.user_id,
      });
    } catch (error) {
      // P8-RULE-02: a notification never fails the write that raised it.
      this.log.error({ err: error, code, leave_id: leave.id }, 'leave notification failed');
    }
  }
}
