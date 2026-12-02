import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import {
  REALTIME_EVENTS,
  type RealtimeEventEntry,
  buildEnvelope,
  firstMoneyMember,
  isRoom,
  toMmtIso,
} from '@point/shared';
import type { Logger } from 'pino';

import { Clock } from '../../../common/clock/clock.js';
import { type DomainEvent, DomainEvents } from '../../../common/events/domain-events.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { RealtimePublisher } from './publisher.js';

// From a collected event to the publisher (ADR-002 event rule · API-RT-02 · add-realtime-gateway design
// D4). `TransactionRunner.run` delivers collected events after the commit, each handler as a background
// task outside the transaction scope — in a job there is no request context and the path is the same, and a
// handler that throws is logged by `BackgroundTasks` and never reaches the committed action or the next
// event. The bridge registers one handler per name of the catalogue (`REALTIME_EVENTS`); an event name
// outside it has no handler, so `DomainEvents.deliver` warns when such an event carries `rooms`.
//
// The steps of D4 built here: (1) `rooms` missing or empty, (2) a room that is not valid, (3) the money
// member and the strict schema, (4) the envelope, (7) the publisher. Step 5 (`session.updated` recomputes
// the rooms first) comes with the gateway (A4), step 6 (coalescing) and `session.revoked` with A5. Error
// lines name the event and the member, never a value, and no room (CG-OBS-03).
@Injectable()
export class RealtimeBridge implements OnModuleInit {
  constructor(
    private readonly events: DomainEvents,
    private readonly publisher: RealtimePublisher,
    private readonly clock: Clock,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  onModuleInit(): void {
    for (const entry of REALTIME_EVENTS) {
      this.events.on(entry.name, (event) => {
        this.handle(entry, event);
      });
    }
  }

  private handle(entry: RealtimeEventEntry, event: DomainEvent): void {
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
    const envelope = buildEnvelope(entry, parsed.data, toMmtIso(this.clock.now()));
    this.publisher.publish({ rooms: [...new Set(rooms)], envelope });
  }
}
