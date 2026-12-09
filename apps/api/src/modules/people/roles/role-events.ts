import { Injectable } from '@nestjs/common';
import { ROLE_HOLDERS_MAX, sessionUpdated } from '@point/shared';

import { DomainEvents } from '../../../common/events/domain-events.js';

// The sockets a role change reaches (add-role-permission-matrix design D8 · API-RT-02 · owner RM4 / RM12): one
// `session.updated` `role_changed` per distinct user, collected inside the transaction after the audit call and
// published by the runner once it commits; a refusal, a repeat or a rollback publishes none. The builder and its
// `rooms = ['user:<id>']` are `add-realtime-gateway`'s; the event holds no id of anyone else (owner RT-11).
@Injectable()
export class RoleEvents {
  constructor(private readonly events: DomainEvents) {}

  /** At most `ROLE_HOLDERS_MAX` users, each once. */
  roleChanged(userIds: readonly string[]): void {
    for (const userId of [...new Set(userIds)].slice(0, ROLE_HOLDERS_MAX)) {
      this.events.collect(sessionUpdated(userId, 'role_changed'));
    }
  }
}
