import type { RealtimeEnvelope, Room } from '@point/shared';

// The one outward seam of the realtime gateway (ADR-001 rule 1 · CG-ARCH-05 · add-realtime-gateway design
// D1): the bridge hands every validated event to a `RealtimePublisher`. There is one implementation of the
// socket (`SocketIoPublisher`, part A4) and one in-memory fake; until A4 the module provides the fake, so
// every event that carries `rooms` already reaches `publish` in an integration test.

/** What leaves for the sockets: the envelope and the rooms it goes to (ADR-008's `publish(event, rooms, payload)`). */
export interface RealtimeMessage {
  readonly rooms: readonly Room[];
  readonly envelope: RealtimeEnvelope;
}

export abstract class RealtimePublisher {
  /** Sends the envelope once to every socket of the union of `rooms`. */
  abstract publish(message: RealtimeMessage): void;
  /** Sends the envelope to the sockets of one session (`session.revoked`, part A5). */
  abstract sendToSession(sessionId: string, envelope: RealtimeEnvelope): void;
  /** Closes the sockets of one session after what was sent has been flushed. */
  abstract disconnectSession(sessionId: string): void;
}
