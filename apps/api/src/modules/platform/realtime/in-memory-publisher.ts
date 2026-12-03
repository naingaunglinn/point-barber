import type { RealtimeEnvelope } from '@point/shared';

import {
  type ConnectedUser,
  type RealtimeMessage,
  RealtimePublisher,
  type RefreshResult,
} from './publisher.js';

/** How many messages the fake keeps; the oldest go first, so a long-running process never grows without bound. */
export const IN_MEMORY_PUBLISHER_KEEPS = 1_000;

/** What `sendToSession` was asked to send. */
export interface SessionMessage {
  readonly session_id: string;
  readonly envelope: RealtimeEnvelope;
}

/**
 * The in-memory fake of `RealtimePublisher` (CG-ARCH-05): it records what was published and opens no socket.
 * Tests read `messages`; the integration tests of the other changes use it through `startTestApp`.
 */
export class InMemoryRealtimePublisher extends RealtimePublisher {
  readonly messages: RealtimeMessage[] = [];
  readonly sessionMessages: SessionMessage[] = [];
  readonly disconnectedSessions: string[] = [];
  readonly disconnectedUsers: string[] = [];
  readonly refreshedUsers: string[] = [];
  /** The users a test says have open sockets. */
  connected: readonly ConnectedUser[] = [];

  override publish(message: RealtimeMessage): void {
    this.keep(this.messages, message);
  }

  override sendToSession(sessionId: string, envelope: RealtimeEnvelope): void {
    this.keep(this.sessionMessages, { session_id: sessionId, envelope });
  }

  override disconnectSession(sessionId: string): void {
    this.keep(this.disconnectedSessions, sessionId);
  }

  override disconnectUsers(userIds: readonly string[]): void {
    for (const userId of userIds) this.keep(this.disconnectedUsers, userId);
  }

  override refreshUser(userId: string): Promise<RefreshResult> {
    this.keep(this.refreshedUsers, userId);
    return Promise.resolve({ sockets: 0, joined: 0, left: 0, failed: false });
  }

  override connectedUsers(): readonly ConnectedUser[] {
    return this.connected;
  }

  /** The names of the events published so far, oldest first. */
  published(): string[] {
    return this.messages.map((message) => message.envelope.event);
  }

  clear(): void {
    this.messages.length = 0;
    this.sessionMessages.length = 0;
    this.disconnectedSessions.length = 0;
    this.disconnectedUsers.length = 0;
    this.refreshedUsers.length = 0;
  }

  private keep<T>(list: T[], item: T): void {
    list.push(item);
    if (list.length > IN_MEMORY_PUBLISHER_KEEPS) list.shift();
  }
}
