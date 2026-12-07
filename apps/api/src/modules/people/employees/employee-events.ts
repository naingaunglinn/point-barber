import { Injectable } from '@nestjs/common';
import { sessionUpdated } from '@point/shared';

import { DomainEvents } from '../../../common/events/domain-events.js';

// The in-process events of the employee writes (add-employee-management design D11 · API-RT-03 notes):
// collected inside the transaction, raised by the runner after commit, never sent to a socket (no
// `rooms`). They carry ids and codes only. The two changes that reach the person's open app also collect one
// `session.updated` for their sockets (Part 1 §11 · add-employee-management 13b.1), after the in-process event.
export const EMPLOYEE_FLAG_CHANGED = 'employee.flag_changed';
export const EMPLOYEE_DEACTIVATED = 'employee.deactivated';
export const EMPLOYEE_SCOPE_CHANGED = 'employee.scope_changed';

@Injectable()
export class EmployeeEvents {
  constructor(private readonly events: DomainEvents) {}

  /** `show_own_earnings` changed (P1.EMP.04 · P1-RULE-06). */
  flagChanged(userId: string): void {
    this.events.collect({
      name: EMPLOYEE_FLAG_CHANGED,
      payload: { user_id: userId, reason: 'flag_changed' },
    });
    this.events.collect(sessionUpdated(userId, 'flag_changed'));
  }

  /** The employee left: status 0, 2 or 3 (P1.EMP.05 · design D7). Ids only. */
  deactivated(employeeId: string, userId: string): void {
    this.events.collect({
      name: EMPLOYEE_DEACTIVATED,
      payload: { employee_id: employeeId, user_id: userId },
    });
  }

  /** A branch assignment was added or ended (P1.EMP.07 / 08 · owner RT-9). */
  scopeChanged(userId: string): void {
    this.events.collect({ name: EMPLOYEE_SCOPE_CHANGED, payload: { user_id: userId } });
    this.events.collect(sessionUpdated(userId, 'scope_changed'));
  }
}
