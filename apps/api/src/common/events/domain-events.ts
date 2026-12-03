import { Inject, Injectable } from '@nestjs/common';
import type { Room } from '@point/shared';
import type { Logger } from 'pino';

import { TransactionScope } from '../database/transaction-scope.js';
import { BackgroundTasks } from '../http/background-tasks.js';
import { LOGGER } from '../logging/logger.js';

// In-process events (ADR-001 rule 1 · add-foundation-auth-access design D1 · D3): a module tells
// another module what happened without a call into it. An event is collected inside the transaction
// that caused it and delivered by TransactionRunner after commit — never after a rollback. Each
// handler runs as a background task: it opens its own transaction, and its failure is logged.
export interface DomainEvent {
  readonly name: string;
  readonly payload: Readonly<Record<string, unknown>>;
  /** The realtime rooms the event is delivered to (API-RT-01) — a top-level member, never in `payload`. */
  readonly rooms?: readonly Room[];
}

type Handler = (event: DomainEvent) => Promise<void> | void;

@Injectable()
export class DomainEvents {
  private readonly handlers = new Map<string, Handler[]>();

  constructor(
    private readonly background: BackgroundTasks,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  on(name: string, handler: Handler): void {
    this.handlers.set(name, [...(this.handlers.get(name) ?? []), handler]);
  }

  /** Keeps the event until the current transaction commits. */
  collect(event: DomainEvent): void {
    TransactionScope.require('DomainEvents.collect').events.push(event);
  }

  /** Called by TransactionRunner once the transaction has committed. */
  deliver(events: readonly DomainEvent[]): void {
    for (const event of events) {
      const handlers = this.handlers.get(event.name) ?? [];
      // An event meant for sockets (`rooms`) whose name is not in the realtime catalogue is never sent:
      // say so once (add-realtime-gateway design D4). An event without `rooms` is silent, as before.
      if (handlers.length === 0 && event.rooms !== undefined) {
        this.log.warn({ event: event.name }, 'domain event with rooms has no handler');
      }
      for (const handler of handlers) {
        this.background.run(() => handler(event));
      }
    }
  }
}
