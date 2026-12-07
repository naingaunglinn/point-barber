import { Injectable } from '@nestjs/common';

import { DomainEvents } from '../../../common/events/domain-events.js';

/** `employee.sessions_revoked_by_admin` — in-process only, ids and counts only (design D11 · ADR-008). */
export const SESSIONS_REVOKED_BY_ADMIN = 'employee.sessions_revoked_by_admin';

// The event of P1.EMP.16, collected inside the transaction and raised by the runner after the commit; a
// rolled-back request raises nothing. The rest of the employee events come with their own tasks.
@Injectable()
export class SessionAdminEvents {
  constructor(private readonly events: DomainEvents) {}

  sessionsRevokedByAdmin(payload: {
    readonly user_id: string;
    readonly count: number;
    readonly by_user_id: string | null;
  }): void {
    this.events.collect({ name: SESSIONS_REVOKED_BY_ADMIN, payload });
  }
}
