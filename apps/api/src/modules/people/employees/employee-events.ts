import { Injectable } from '@nestjs/common';

import { DomainEvents } from '../../../common/events/domain-events.js';

// The in-process events of the employee writes (add-employee-management design D11 · API-RT-03 notes):
// collected inside the transaction, raised by the runner after commit, never sent to a socket (no
// `rooms`). They carry ids and codes only.
export const EMPLOYEE_FLAG_CHANGED = 'employee.flag_changed';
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
  }

  /** A branch assignment was added or ended (P1.EMP.07 / 08 · owner RT-9). */
  scopeChanged(userId: string): void {
    this.events.collect({ name: EMPLOYEE_SCOPE_CHANGED, payload: { user_id: userId } });
  }
}
