import type { RealtimeEnvelope } from '@point/shared';

import { type RealtimeMessage, RealtimePublisher } from './publisher.js';

/** How many messages the fake keeps; the oldest go first, so a long-running process never grows without bound. */
export const IN_MEMORY_PUBLISHER_KEEPS = 1_000;

/** What `sendToSession` was asked to send. */
export interface SessionMessage {
  readonly session_id: string;
  readonly envelope: RealtimeEnvelope;
}

/**
 * The in-memory fake of `RealtimePublisher` (CG-ARCH-05): it records what was published and opens no socket.
 * Tests read `messages`; the application uses it until `SocketIoPublisher` (part A4) replaces it.
 */
export class InMemoryRealtimePublisher extends RealtimePublisher {
  readonly messages: RealtimeMessage[] = [];
  readonly sessionMessages: SessionMessage[] = [];
  readonly disconnectedSessions: string[] = [];

  override publish(message: RealtimeMessage): void {
    this.keep(this.messages, message);
  }

  override sendToSession(sessionId: string, envelope: RealtimeEnvelope): void {
    this.keep(this.sessionMessages, { session_id: sessionId, envelope });
  }

  override disconnectSession(sessionId: string): void {
    this.keep(this.disconnectedSessions, sessionId);
  }

  /** The names of the events published so far, oldest first. */
  published(): string[] {
    return this.messages.map((message) => message.envelope.event);
  }

  clear(): void {
    this.messages.length = 0;
    this.sessionMessages.length = 0;
    this.disconnectedSessions.length = 0;
  }

  private keep<T>(list: T[], item: T): void {
    list.push(item);
    if (list.length > IN_MEMORY_PUBLISHER_KEEPS) list.shift();
  }
}
