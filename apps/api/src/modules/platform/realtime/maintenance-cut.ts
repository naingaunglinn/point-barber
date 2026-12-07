import { Inject, Injectable } from '@nestjs/common';
import { todayMmt } from '@point/shared';
import type { Logger } from 'pino';

import { GrantSet } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import type { DomainEvent } from '../../../common/events/domain-events.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { MaintenanceGate } from '../settings/maintenance-gate.js';
import { RegisteredGrantSource } from '../settings/ports.js';
import { RealtimePublisher } from './publisher.js';

// Maintenance turns on while sockets are open (API-AUTH-06 · P1-RULE-04 · D-PLT-08 · RT-12 · add-realtime-gateway
// design D6a): the sockets of every user who is not an admin — a holder of `settings.update` with company scope —
// are closed, with no event. The bridge calls `handle` for the in-process `settings.changed`, which the settings
// write collects and `TransactionRunner` delivers after commit, so a rolled-back write cuts nobody. The current
// value, not the event, decides. A user whose grants cannot be read is closed too (fail closed).
const MAINTENANCE_KEY = 'system.maintenance';

@Injectable()
export class MaintenanceCut {
  constructor(
    private readonly gate: MaintenanceGate,
    private readonly grantSource: RegisteredGrantSource,
    private readonly publisher: RealtimePublisher,
    private readonly clock: Clock,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  async handle(event: DomainEvent): Promise<void> {
    if (event.payload['key'] !== MAINTENANCE_KEY) return;
    if (!(await this.gate.isOn())) return;
    const users = this.publisher.connectedUsers();
    const closed: string[] = [];
    let socketsClosed = 0;
    let socketsKept = 0;
    for (const user of users) {
      if (await this.isAdmin(user.employee_id)) {
        socketsKept += user.sockets;
      } else {
        closed.push(user.user_id);
        socketsClosed += user.sockets;
      }
    }
    this.publisher.disconnectUsers(closed);
    this.log.info(
      { users: users.length, sockets_closed: socketsClosed, sockets_kept: socketsKept },
      'rt.maintenance_cut',
    );
  }

  /** The test of `StoreMaintenanceGate.assertOpen()`: company-scope `settings.update`; unreadable grants are not admin. */
  private async isAdmin(employeeId: string): Promise<boolean> {
    try {
      const grants = GrantSet.build(
        await this.grantSource.rowsFor(employeeId),
        todayMmt(this.clock.now()),
      );
      return grants.isCompany('settings.update');
    } catch {
      return false;
    }
  }
}
