import type { RealtimeEnvelope, Room } from '@point/shared';

// The one outward seam of the realtime gateway (ADR-001 rule 1 · CG-ARCH-05 · add-realtime-gateway design
// D1): the bridge hands every validated event to a `RealtimePublisher`. There is one implementation of the
// socket (`SocketIoPublisher`) and one in-memory fake that the integration tests use, so every event that
// carries `rooms` reaches `publish` in a test without a socket.

/** What leaves for the sockets: the envelope and the rooms it goes to (ADR-008's `publish(event, rooms, payload)`). */
export interface RealtimeMessage {
  readonly rooms: readonly Room[];
  readonly envelope: RealtimeEnvelope;
}

/** A user with open sockets, and how many (the maintenance cut and the midnight recompute read them). */
export interface ConnectedUser {
  readonly user_id: string;
  readonly employee_id: string;
  readonly sockets: number;
}

/** What `refreshUser` did to the sockets of one user: counts only (CG-OBS-03). */
export interface RefreshResult {
  readonly sockets: number;
  readonly joined: number;
  readonly left: number;
  /** The new computation failed: the user's sockets were disconnected (fail closed, D7). */
  readonly failed: boolean;
}

export abstract class RealtimePublisher {
  /** Sends the envelope once to every socket of the union of `rooms`. */
  abstract publish(message: RealtimeMessage): void;
  /** Sends the envelope to the sockets of one session (`session.revoked`). */
  abstract sendToSession(sessionId: string, envelope: RealtimeEnvelope): void;
  /** Closes the sockets of one session after what was sent has been flushed. */
  abstract disconnectSession(sessionId: string): void;
  /** Closes every socket of the listed users, no event sent (maintenance, design D6a). */
  abstract disconnectUsers(userIds: readonly string[]): void;
  /**
   * Computes the read scope of the user again and joins and leaves rooms to match (design D7); when it cannot
   * be computed the user's sockets are disconnected, so none of them gets the event that follows.
   */
  abstract refreshUser(userId: string): Promise<RefreshResult>;
  /** The distinct users with an open socket. */
  abstract connectedUsers(): readonly ConnectedUser[];
}
