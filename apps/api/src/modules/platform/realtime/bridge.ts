import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  REALTIME_EVENTS,
  type RealtimeEventEntry,
  buildEnvelope,
  firstMoneyMember,
  isRoom,
  sessionRevoked,
  toMmtIso,
} from '@point/shared';
import type { Logger } from 'pino';
import { z } from 'zod';

import { Clock } from '../../../common/clock/clock.js';
import { type DomainEvent, DomainEvents } from '../../../common/events/domain-events.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { BranchCoalescer } from './coalescer.js';
import { MaintenanceCut } from './maintenance-cut.js';
import { RealtimePublisher } from './publisher.js';

// From a collected event to the publisher (ADR-002 event rule · API-RT-02 · add-realtime-gateway design D4 ·
// D5 · D8). `TransactionRunner.run` delivers collected events after the commit, each handler as a background
// task outside the transaction scope — in a job there is no request context and the path is the same, and a
// handler that throws is logged by `BackgroundTasks` and never reaches the committed action or the next
// event. The bridge registers one handler per name of the catalogue (`REALTIME_EVENTS`), one for
// `auth.session_revoked` and one more for `settings.changed` (the maintenance cut); an event name outside
// the catalogue has no bridge handler, so `DomainEvents.deliver` warns when such an event carries `rooms`.
//
// The steps of D4: (1) `rooms` missing or empty, (2) a room that is not valid, (3) the money member and the
// strict schema, (4) the envelope, (5) `session.updated` recomputes the rooms of the user's sockets first,
// (6) coalescing of the `visit_sale` family, (7) the publisher. Error lines name the event and the member,
// never a value, and no room (CG-OBS-03).

const REVOKED = z.object({
  user_id: z.uuid(),
  session_id: z.uuid(),
  revoke_reason: z.number().int(),
});

const SESSION_UPDATED = 'session.updated';
const BRANCH_ROOM = 'branch:';
const USER_ROOM = 'user:';

@Injectable()
export class RealtimeBridge implements OnModuleInit, OnModuleDestroy {
  private readonly coalescer: BranchCoalescer;

  constructor(
    private readonly events: DomainEvents,
    private readonly publisher: RealtimePublisher,
    private readonly clock: Clock,
    private readonly maintenanceCut: MaintenanceCut,
    @Inject(LOGGER) private readonly log: Logger,
  ) {
    this.coalescer = new BranchCoalescer(clock, (message) => {
      this.publisher.publish(message);
    });
  }

  onModuleInit(): void {
    for (const entry of REALTIME_EVENTS) {
      this.events.on(entry.name, (event) => this.handle(entry, event));
    }
    this.events.on('auth.session_revoked', (event) => {
      this.revoked(event);
    });
    this.events.on('settings.changed', (event) => this.maintenanceCut.handle(event));
  }

  onModuleDestroy(): void {
    this.coalescer.close();
  }

  /** Forgets what each branch emitted last and drops held messages and their timers (shutdown, and the tests). */
  resetCoalescing(): void {
    this.coalescer.close();
  }

  private async handle(entry: RealtimeEventEntry, event: DomainEvent): Promise<void> {
    const { rooms } = event;
    if (rooms === undefined || rooms.length === 0) {
      this.log.debug({ event: entry.name }, 'realtime event has no rooms');
      return;
    }
    if (!rooms.every(isRoom)) {
      this.log.error({ event: entry.name }, 'realtime event has a malformed room');
      return;
    }
    const money = firstMoneyMember(event.payload);
    if (money !== undefined) {
      this.log.error({ event: entry.name, member: money }, 'realtime event carries a money member');
      return;
    }
    const parsed = entry.payload.safeParse(event.payload);
    if (!parsed.success) {
      const [issue] = parsed.error.issues;
      const member =
        issue?.code === 'unrecognized_keys' ? issue.keys.join(',') : (issue?.path.join('.') ?? '');
      this.log.error({ event: entry.name, member }, 'realtime event does not match its schema');
      return;
    }
    const unique = [...new Set(rooms)];
    const envelope = buildEnvelope(entry, parsed.data, toMmtIso(this.clock.now()));
    // 5. The rooms of the user's sockets are computed again before the event is sent (D7).
    if (entry.name === SESSION_UPDATED) {
      for (const room of unique) {
        if (room.startsWith(USER_ROOM))
          await this.publisher.refreshUser(room.slice(USER_ROOM.length));
      }
    }
    const message = { rooms: unique, envelope };
    // 6. At most one `visit.*` / `sale.*` message per branch per second (D5).
    const branch = unique.find((room) => room.startsWith(BRANCH_ROOM));
    if (entry.family === 'visit_sale' && branch !== undefined) {
      if (this.coalescer.offer(branch.slice(BRANCH_ROOM.length), message) === 'held') return;
    }
    this.publisher.publish(message);
  }

  /** `auth.session_revoked` → `session.revoked` to the sockets of that session, then they are closed (D8). */
  private revoked(event: DomainEvent): void {
    const payload = REVOKED.safeParse(event.payload);
    if (!payload.success) {
      this.log.error({ event: event.name }, 'session revoked event does not match its schema');
      return;
    }
    const { session_id, revoke_reason } = payload.data;
    const envelope = buildEnvelope(
      sessionRevoked,
      { session_id, revoke_reason },
      toMmtIso(this.clock.now()),
    );
    this.publisher.sendToSession(session_id, envelope);
    this.publisher.disconnectSession(session_id);
  }
}
